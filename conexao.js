// conexao.js - Encontra um parceiro e abre um canal seguro com ele, sem servidor próprio.
//
// 1. FILA    Todo mundo entra na fila e depois procura alguém livre nela. A reserva é
//            uma única escrita atômica, e quem decide é a regra do banco: duas pessoas
//            nunca reservam a mesma, e quem reserva sai da fila no mesmo instante.
// 2. SALA    Caixa de correio que só os dois leem. Serve para combinar a conexão.
// 3. DIRETO  WebRTC (P2P, criptografado). Assim que abre, a sala é apagada e saímos do
//            Firebase, liberando uma das 100 conexões simultâneas do plano gratuito.
// 4. RELAY   Se a rede bloquear o P2P, as mensagens passam pela própria sala, cifradas
//            de ponta a ponta e apagadas na entrega. Substitui um servidor TURN pago.
//            Também é o modo "ocultar meu IP": se um dos dois pedir, o WebRTC nem começa,
//            porque é ele que mostra o IP de um para o outro.
import { ref, set, update, push, get, remove, onValue, onChildAdded, onDisconnect, query, orderByChild, limitToFirst, serverTimestamp, increment, goOffline, goOnline } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { db, entrar } from "./firebase.js";

const rtcConfig = {
	iceServers: [
		{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
		{ urls: 'stun:stun.cloudflare.com:3478' }
	]
};

const LIMITE_P2P_MS = 10000;      // sem canal direto até aqui: usa o relay
const LIMITE_TOTAL_MS = 20000;    // nem relay respondeu: parceiro sumiu, procura outro
const NOVA_BUSCA_MS = 10000;      // rede de segurança enquanto espera na fila
const EVITAR_REPETIDO_MS = 8000;  // prefere não cair de novo com quem acabou de sair

const UM_DIA_MS = 86400000;

let atual = null;
let ultimoParceiro = null; // uid de quem dá para denunciar ou bloquear agora
const vistosRecentemente = new Map(); // uid -> até quando evitar

const combina = (a, b) =>
	(a.interesse === 'neutro' || a.interesse === b.genero) &&
	(b.interesse === 'neutro' || b.interesse === a.genero);

// eventos: { aoProcurar(), aoConectar(perfil, modo), aoReceber(texto), aoDesconectar(), aoFalhar(erro) }
export function procurar(perfil, eventos) {
	encerrar();
	ultimoParceiro = null;
	atual = new Busca(perfil, eventos);
	atual.iniciar();
}

// Conversa com um contato. Com sala, atende o chamado dele; sem sala, chama.
export function chamar(perfil, eventos, uid, sala = null) {
	encerrar();
	ultimoParceiro = null;
	atual = new Busca(perfil, eventos);
	atual.contato = { uid, sala };
	atual.iniciar();
}

export function encerrar() {
	if (atual) atual.fechar();
	atual = null;
}

export const conectado = () => !!atual && atual.fase === 'conectado';

export const parceiro = () => ultimoParceiro;

// No modo direto ficamos fora do Firebase: volta só pelo tempo da operação.
export async function comFirebase(operacao) {
	goOnline(db);
	try {
		return await comLimite(operacao(), 15000);
	} finally {
		if (!atual || atual.modo === 'p2p') goOffline(db);
	}
}

// Encerra a conversa e bloqueia a pessoa; com motivo, também denuncia.
// A cópia da conversa (promessa de texto) só vem quando quem denuncia autorizou.
// Funciona mesmo depois que ela já saiu.
export async function bloquear(motivo = null, copiaPronta = null) {
	const alvo = ultimoParceiro;
	if (!alvo) throw new Error('Ninguém para bloquear');
	encerrar();
	goOnline(db); // no modo direto estávamos fora do Firebase
	const [eu, copia] = await Promise.all([entrar(), copiaPronta]);
	const mudancas = {
		[`bloqueios/${eu}/${alvo}`]: true,
		// Quem é bloqueado deixa de ser contato, dos dois lados.
		[`contatos/${eu}/${alvo}`]: null,
		[`contatos/${alvo}/${eu}`]: null,
		[`pedidos/${eu}/${alvo}`]: null,
		[`pedidos/${alvo}/${eu}`]: null
	};
	if (motivo) {
		mudancas[`denuncias/${alvo}/${eu}`] = { motivo, ts: serverTimestamp(), ...(copia && { copia: true }) };
		if (copia) mudancas[`conversas/${alvo}/${eu}`] = copia;
		mudancas[`contagem/${alvo}/n`] = increment(1);
		mudancas[`contagem/${alvo}/ts`] = serverTimestamp();
		if (motivo === 'menor' && await podeSuspenderNaHora(eu)) {
			mudancas[`contagem/${alvo}/menor`] = serverTimestamp();
			mudancas[`alertas/${eu}`] = serverTimestamp();
		}
	}
	await comLimite(update(ref(db), mudancas), copia ? 60000 : 10000);
	if (ultimoParceiro === alvo) ultimoParceiro = null;
	if (!atual) goOffline(db);
}

// "Envolve menor" suspende já na primeira denúncia, mas cada pessoa só causa isso uma vez
// por dia, e não enquanto estiver suspensa pelo mesmo motivo. As regras do banco exigem igual.
async function podeSuspenderNaHora(eu) {
	const ler = caminho => get(ref(db, caminho)).then(s => s.val() || 0);
	const limite = Date.now() - UM_DIA_MS;
	const [alerta, suspensao] = await comLimite(Promise.all([ler(`alertas/${eu}`), ler(`contagem/${eu}/menor`)]), 10000);
	return alerta < limite && suspensao < limite;
}

// Um chat por navegador: duas abas teriam a mesma conta e brigariam pelo lugar na fila.
let abaUnica = null;
function reservarAba() {
	if (!navigator.locks) return Promise.resolve();
	abaUnica ??= new Promise((ok, falha) => {
		// A espera curta cobre o recarregar, quando a página anterior ainda está saindo.
		navigator.locks.request('anonimus-chat', { signal: AbortSignal.timeout(2000) }, () => {
			ok();
			return new Promise(() => {}); // segura até a aba fechar
		}).catch(() => { abaUnica = null; falha(erroCom('outra-aba')); });
	});
	return abaUnica;
}

// Devolve false se não há ninguém conectado.
export function enviar(texto) {
	if (!conectado()) return false;
	atual.transmitir({ t: 'msg', d: texto });
	return true;
}

class Busca {
	constructor(perfil, eventos) {
		this.perfil = perfil;
		this.privado = perfil.privado !== false;
		this.eventos = eventos;
		this.fase = 'inicio'; // inicio | fila | sala | conectado | fim
		this.modo = null;     // null | p2p | relay
		this.limpezas = [];
		this.recebimento = Promise.resolve();
		this.envio = Promise.resolve();
	}

	get viva() { return this.fase !== 'fim'; }

	async iniciar() {
		this.eventos.aoProcurar();
		try {
			await reservarAba();
			if (!this.viva) return;
			goOnline(db);
			this.uid = await entrar();
			if (this.viva) await (this.contato ? this.falarComContato() : this.entrarNaFila());
		} catch (erro) {
			if (!this.viva) return;
			this.fechar();
			this.eventos.aoFalhar(erro);
		}
	}

	// ---------- CONTATO: pula a fila e vai direto para a sala ----------
	async falarComContato() {
		const { uid } = this.contato;
		const meuChamado = ref(db, `chamados/${this.uid}/${uid}`);
		const sala = this.contato.sala || (await get(meuChamado)).val()?.sala; // se ele já está chamando, atende
		if (!this.viva) return;
		if (sala) {
			this.atendendo = true;
			await this.entrarNaSala(sala, uid, false);
			remove(meuChamado).catch(() => {});
			return;
		}

		const nova = push(ref(db, 'salas')).key;
		this.chamadoRef = ref(db, `chamados/${uid}/${this.uid}`);
		await onDisconnect(this.chamadoRef).remove();
		try {
			await update(ref(db), {
				[`salas/${nova}/membros`]: { [this.uid]: true, [uid]: true },
				[`salas/${nova}/chamado`]: uid,
				[`chamados/${uid}/${this.uid}`]: { sala: nova, ts: serverTimestamp() },
				[`encontros/${this.uid}/${uid}`]: serverTimestamp(),
				[`encontros/${uid}/${this.uid}`]: serverTimestamp()
			});
		} catch (erro) {
			throw erroCom(await this.suspenso() ? 'suspenso' : 'contato-indisponivel');
		}
		if (!this.viva) { remove(ref(db, `salas/${nova}`)).catch(() => {}); return; }
		await this.entrarNaSala(nova, uid, true);
	}

	// ---------- 1. FILA ----------
	async entrarNaFila() {
		const eu = {
			genero: this.perfil.gender || 'neutro',
			interesse: this.perfil.interest || 'neutro'
		};
		this.meuLugar = ref(db, `fila/${this.uid}`);

		// onDisconnect antes de entrar: se a aba morrer, o lugar na fila some junto.
		await onDisconnect(this.meuLugar).remove();
		await remove(this.meuLugar);
		if (!this.viva) return;
		try {
			await set(this.meuLugar, { ...eu, ts: serverTimestamp() });
		} catch (erro) {
			throw await this.suspenso() ? erroCom('suspenso') : erro;
		}
		this.esquecerEncontrosAntigos();
		if (!this.viva) { remove(this.meuLugar).catch(() => {}); return; }
		this.fase = 'fila';

		this.limpezas.push(onValue(this.meuLugar, snap => {
			if (this.fase !== 'fila') return;
			const lugar = snap.val();
			if (lugar && lugar.match) {
				// Nesta ordem: o remove dispara este mesmo ouvinte na hora, e ele já precisa estar solto.
				this.entrarNaSala(lugar.match.sala, lugar.match.uid, false);
				remove(this.meuLugar).catch(() => {});
			} else if (!lugar && !this.reservando) {
				this.recomecar(); // a conexão caiu e o servidor nos tirou da fila
			}
		}));

		const repetir = setInterval(() => this.procurarNaFila(eu), NOVA_BUSCA_MS + Math.random() * 3000);
		this.limpezas.push(() => clearInterval(repetir));
		await this.procurarNaFila(eu);
	}

	async suspenso() {
		const ler = async caminho => (await get(ref(db, `${caminho}/${this.uid}`))).val();
		const [banido, contagem] = await Promise.all([ler('banidos'), ler('contagem')]).catch(() => []);
		return !!banido || (!!contagem && ((contagem.n >= 5 && contagem.ts > Date.now() - UM_DIA_MS) || contagem.menor > Date.now() - UM_DIA_MS));
	}

	// Passado o prazo de denúncia, o registro não serve para mais nada.
	async esquecerEncontrosAntigos() {
		try {
			const meus = ref(db, `encontros/${this.uid}`);
			const velhos = {};
			(await get(meus)).forEach(e => { if (e.val() < Date.now() - UM_DIA_MS) velhos[e.key] = null; });
			if (Object.keys(velhos).length) await update(meus, velhos);
		} catch { /* fica para a próxima */ }
	}

	async procurarNaFila(eu) {
		if (this.fase !== 'fila' || this.reservando) return;
		this.reservando = true;
		try {
			const snap = await get(query(ref(db, 'fila'), orderByChild('ts'), limitToFirst(100)));
			const candidatos = [];
			snap.forEach(filho => { candidatos.push([filho.key, filho.val()]); });

			for (const [uid, outro] of candidatos) {
				if (this.fase !== 'fila') return;
				if (uid === this.uid || outro.match || !combina(eu, outro)) continue;
				if ((vistosRecentemente.get(uid) || 0) > Date.now()) continue;

				const sala = push(ref(db, 'salas')).key;
				try {
					await update(ref(db), {
						[`fila/${this.uid}`]: null,
						[`fila/${uid}/match`]: { uid: this.uid, sala },
						[`encontros/${this.uid}/${uid}`]: serverTimestamp(),
						[`encontros/${uid}/${this.uid}`]: serverTimestamp(),
						[`salas/${sala}/membros`]: { [this.uid]: true, [uid]: true }
					});
				} catch {
					continue; // alguém chegou antes (ou nos reservou): tenta o próximo
				}
				if (this.fase !== 'fila') { remove(ref(db, `salas/${sala}`)).catch(() => {}); return; }
				this.entrarNaSala(sala, uid, true);
				return;
			}
		} catch (erro) {
			console.warn('Falha ao consultar a fila, tentando de novo em instantes:', erro);
		} finally {
			this.reservando = false;
		}

		// O servidor pode ter nos tirado da fila no meio da consulta.
		if (this.fase === 'fila') {
			const meu = await get(this.meuLugar).catch(() => null);
			if (this.fase === 'fila' && meu && !meu.exists()) this.recomecar();
		}
	}

	// ---------- 2. SALA ----------
	async entrarNaSala(sala, parceiro, souQuemLiga) {
		this.fase = 'sala';
		this.parceiro = parceiro;
		this.souQuemLiga = souQuemLiga;
		this.limpar(); // solta os ouvintes e o timer da fila
		this.salaRef = ref(db, `salas/${sala}`);
		this.minhaCaixa = ref(db, `salas/${sala}/sinais/${this.uid}`);

		const contarTempo = () => {
			const desistir = setTimeout(() => this.recomecar(), LIMITE_TOTAL_MS);
			this.limiteP2P = setTimeout(() => this.usarRelay(), LIMITE_P2P_MS);
			this.limpezas.push(() => clearTimeout(desistir), () => clearTimeout(this.limiteP2P));
			this.pararDesistencia = () => clearTimeout(desistir);
		};
		// Quem chama um contato espera o tempo que for; o relógio só começa quando ele atende.
		if (this.contato && !this.atendendo) this.aoAtender = contarTempo;
		else contarTempo();

		onDisconnect(this.salaRef).remove().catch(() => {});

		try {
			// Chaves descartáveis, usadas só se o relay for necessário.
			this.chaves = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
			const publica = await crypto.subtle.exportKey('raw', this.chaves.publicKey);
			if (this.fase !== 'sala') return;
			this.sinalizar({ t: 'chave', d: paraBase64(publica), privado: this.privado });

			// Se a sala sumir, o parceiro saiu. No modo direto isso é esperado.
			this.limpezas.push(onValue(ref(db, `salas/${sala}/membros`), snap => {
				if (!snap.exists()) this.salaSumiu();
			}, () => this.salaSumiu()));

			this.limpezas.push(onChildAdded(ref(db, `salas/${sala}/sinais/${parceiro}`), snap => {
				const bruto = snap.val();
				remove(snap.ref).catch(() => {});
				// Em série: a oferta sempre é aplicada antes dos candidatos que vêm depois dela.
				this.recebimento = this.recebimento
					.then(() => this.viva && this.tratarSinal(JSON.parse(bruto)))
					.catch(erro => console.warn('Sinal ignorado:', erro));
			}, () => this.salaSumiu()));
		} catch (erro) {
			console.warn('Falha ao abrir a sala:', erro);
			this.recomecar();
		}
	}

	salaSumiu() {
		if (!this.viva || this.modo === 'p2p') return;
		if (this.canal && this.canal.readyState === 'open' && this.modo !== 'relay') return;
		if (this.fase === 'conectado') this.cair();
		else if (this.fase === 'sala') this.recomecar();
	}

	sinalizar(sinal) {
		return push(this.minhaCaixa, JSON.stringify(sinal)).catch(erro => {
			if (this.viva && this.modo !== 'p2p') console.warn('Falha ao sinalizar:', erro);
		});
	}

	async tratarSinal({ t, d, privado }) {
		if (t === 'chave') {
			if (this.aoAtender) this.aoAtender();
			this.aoAtender = null;
			await this.derivarChave(d);
			if (this.privado || privado) this.usarRelay();
			else await this.iniciarP2P();
		} else if (t === 'relay') {
			this.usarRelay();
		} else if (t === 'cifrado') {
			// Os sinais chegam em ordem, então 'chave' sempre foi tratada antes.
			const [iv, dados] = d;
			const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(iv) }, this.chaveComum, deBase64(dados));
			this.usarRelay();
			this.receber(JSON.parse(new TextDecoder().decode(claro)));
		} else if (this.modo === 'relay' || !this.pc) {
			return; // já desistimos do P2P
		} else if (t === 'sdp') {
			await this.pc.setRemoteDescription(d);
			if (d.type === 'offer') {
				await this.apresentar(await this.pc.createAnswer());
			}
		} else if (t === 'ice') {
			await this.pc.addIceCandidate(d);
		}
	}

	// ---------- 3. DIRETO (P2P) ----------
	async iniciarP2P() {
		if (this.modo || this.fase !== 'sala') return;
		try {
			this.criarPeer(this.souQuemLiga);
			if (this.souQuemLiga) await this.apresentar(await this.pc.createOffer());
		} catch (erro) {
			console.warn('P2P indisponível, usando relay:', erro);
			this.usarRelay();
		}
	}

	criarPeer(souQuemLiga) {
		const pc = this.pc = new RTCPeerConnection(rtcConfig);
		pc.onicecandidate = e => {
			if (e.candidate && this.fase === 'sala' && !this.modo) this.sinalizar({ t: 'ice', d: e.candidate.toJSON() });
		};
		pc.onconnectionstatechange = () => {
			if (this.pc !== pc || pc.connectionState !== 'failed') return;
			if (this.modo === 'p2p') this.cair();
			else this.usarRelay();
		};
		if (souQuemLiga) this.prepararCanal(pc.createDataChannel('chat_anonimus'));
		else pc.ondatachannel = e => this.prepararCanal(e.channel);
	}

	// O SDP sai antes de setLocalDescription, que é quem começa a gerar candidatos:
	// assim o parceiro nunca recebe um candidato antes do SDP correspondente.
	async apresentar(descricao) {
		this.sinalizar({ t: 'sdp', d: { type: descricao.type, sdp: descricao.sdp } });
		await this.pc.setLocalDescription(descricao);
	}

	prepararCanal(canal) {
		this.canal = canal;
		const aberto = () => {
			// O "olá" do parceiro pode chegar antes deste evento; o nosso precisa sair mesmo assim,
			// senão só um dos lados se considera conectado.
			if (this.modo === 'relay' || !this.viva) return;
			clearTimeout(this.limiteP2P);
			canal.send(JSON.stringify({ t: 'ola', d: this.cartao() }));
		};
		canal.onmessage = e => {
			if (this.canal !== canal || !this.viva) return;
			let pacote;
			try { pacote = JSON.parse(e.data); } catch { return; }
			// O "olá" prova que o canal funciona nos dois sentidos: já dá para sair do Firebase.
			if (pacote.t === 'ola' && !this.modo) {
				this.modo = 'p2p';
				this.limpar();
				goOffline(db); // o onDisconnect apaga a sala
			}
			if (this.modo === 'p2p') this.receber(pacote);
		};
		canal.onclose = () => {
			if (this.canal !== canal || !this.viva || this.modo === 'relay') return;
			if (this.fase === 'conectado') this.cair();
			else this.recomecar();
		};
		if (canal.readyState === 'open') aberto();
		else canal.onopen = aberto;
	}

	// ---------- 4. RELAY CIFRADO ----------
	usarRelay() {
		if (!this.viva || this.modo) return;
		this.modo = 'relay';
		clearTimeout(this.limiteP2P);
		this.fecharPeer();
		this.sinalizar({ t: 'relay' });
		this.transmitir({ t: 'ola', d: this.cartao() });
	}

	async derivarChave(publicaBase64) {
		const publica = await crypto.subtle.importKey('raw', deBase64(publicaBase64), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
		const segredo = await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, this.chaves.privateKey, 256);
		const base = await crypto.subtle.importKey('raw', segredo, 'HKDF', false, ['deriveKey']);
		this.chaveComum = await crypto.subtle.deriveKey(
			{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(this.salaRef.key) },
			base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
		if (this.avisarChave) this.avisarChave();
	}

	async cifrar(pacote) {
		if (!this.chaveComum) await new Promise(pronto => { this.avisarChave = pronto; });
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.chaveComum, new TextEncoder().encode(JSON.stringify(pacote)));
		return { t: 'cifrado', d: [paraBase64(iv), paraBase64(dados)] };
	}

	// ---------- COMUM ----------
	transmitir(pacote) {
		if (this.modo === 'p2p') {
			if (this.canal.readyState === 'open') this.canal.send(JSON.stringify(pacote));
			return;
		}
		this.envio = this.envio
			.then(() => this.cifrar(pacote))
			.then(sinal => this.viva && this.sinalizar(sinal))
			.catch(erro => console.warn('Falha ao enviar:', erro));
	}

	receber({ t, d }) {
		if (t === 'ola' && this.fase === 'sala') {
			this.pararDesistencia();
			this.fase = 'conectado';
			ultimoParceiro = this.parceiro;
			vistosRecentemente.set(this.parceiro, Infinity);
			this.eventos.aoConectar(d && typeof d === 'object' ? d : {}, this.modo);
		} else if (t === 'msg' && this.fase === 'conectado') {
			this.eventos.aoReceber(d);
		}
	}

	// Nome e foto só vão para o parceiro, pelo canal já seguro, nunca para a fila.
	cartao() {
		const { name, avatar, gender } = this.perfil;
		return { name, avatar, gender };
	}

	cair() {
		this.fechar();
		this.eventos.aoDesconectar();
	}

	recomecar() {
		if (!this.viva || atual !== this) return;
		if (this.contato) { // nunca troca um contato por um desconhecido
			this.fechar();
			this.eventos.aoFalhar(erroCom('contato-nao-atendeu'));
			return;
		}
		if (this.parceiro) vistosRecentemente.set(this.parceiro, Date.now() + EVITAR_REPETIDO_MS);
		procurar(this.perfil, this.eventos);
	}

	limpar() {
		this.limpezas.splice(0).forEach(f => f());
	}

	fecharPeer() {
		if (this.pc) this.pc.close();
		this.pc = this.canal = null;
	}

	fechar() {
		if (!this.viva) return;
		if (this.fase === 'conectado') vistosRecentemente.set(this.parceiro, Date.now() + EVITAR_REPETIDO_MS);
		const { modo, salaRef, meuLugar, chamadoRef } = this;
		this.fase = 'fim';
		this.limpar();
		this.fecharPeer();
		if (chamadoRef && modo !== 'p2p') remove(chamadoRef).catch(() => {});
		if (salaRef && modo !== 'p2p') remove(salaRef).catch(() => {});
		else if (!salaRef && meuLugar) remove(meuLugar).catch(() => {});
	}
}

function erroCom(codigo) {
	return Object.assign(new Error(codigo), { codigo });
}

function comLimite(promessa, ms) {
	return Promise.race([promessa, new Promise((_, falha) => setTimeout(() => falha(erroCom('demorou')), ms))]);
}

function paraBase64(buffer) {
	let texto = '';
	for (const byte of new Uint8Array(buffer)) texto += String.fromCharCode(byte);
	return btoa(texto);
}

function deBase64(base64) {
	return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}
