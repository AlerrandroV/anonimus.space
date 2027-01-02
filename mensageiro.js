// mensageiro.js - Mensagens entre amigos. Não há caixa de entrada: só sai mensagem para quem está online.
// Ela passa pelo banco cifrada de ponta a ponta, o aparelho de destino a guarda e a apaga do banco
// na mesma hora. Apagar é também o recibo: é assim que quem enviou sabe que chegou.
import { ref, get, set, remove, onValue, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { db } from "./firebase.js";
import { guardarMensagem, lerMensagem, lerChave, guardarChave } from "./historico.js";

const LIMITE_RECIBO_MS = 15000;
const TENTATIVAS = 4;         // cobre o instante em que o amigo troca de página
const MAX_CONTEUDO = 2900000; // cifrado e em base64, cabe no limite de database.rules.json

// Nunca repete: a ordem da conversa e a paginação dependem disso.
let ultimoInstante = 0;
const instante = () => (ultimoInstante = Math.max(Date.now(), ultimoInstante + 1));

const espera = ms => new Promise(ok => setTimeout(ok, ms));
const bytes = texto => new TextEncoder().encode(texto);

// ---------- Aviso entre as partes da página e entre abas ----------
const canal = new BroadcastChannel('anonimus-conversas');
export const avisarMudanca = mudanca => canal.postMessage(mudanca);
export function aoMudarConversas(avisar) {
	const ouvinte = new BroadcastChannel('anonimus-conversas');
	ouvinte.onmessage = e => avisar(e.data);
	return () => ouvinte.close();
}

// ---------- Chaves ----------
// A privada nunca sai deste navegador; a pública só os amigos leem.
async function minhaChave(eu) {
	const par = await lerChave(eu) || await guardarChave(eu, await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']));
	return { privada: par.privateKey, publica: paraBase64(await crypto.subtle.exportKey('raw', par.publicKey)) };
}

export async function publicarChave(eu) {
	await set(ref(db, `chaves/${eu}`), (await minhaChave(eu)).publica);
}

async function chaveComum(eu, outro, privada, publicaDoOutro) {
	const publica = await crypto.subtle.importKey('raw', deBase64(publicaDoOutro), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
	const segredo = await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, privada, 256);
	const base = await crypto.subtle.importKey('raw', segredo, 'HKDF', false, ['deriveKey']);
	return crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytes([eu, outro].sort().join('|')) },
		base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ---------- Enviar ----------
const enviando = new Set();
let fila = Promise.resolve(); // uma por vez, para chegarem na ordem

export const envioEmAndamento = id => enviando.has(id);
export const esperarEnvios = () => fila;
export const cabe = conteudo => JSON.stringify(conteudo).length <= MAX_CONTEUDO;

export async function mandar(eu, outro, conteudo) {
	const m = { eu, outro, id: crypto.randomUUID(), n: instante(), de: 'eu', conteudo, estado: 'enviando' };
	enviando.add(m.id);
	await guardarMensagem(m);
	avisarMudanca({ tipo: 'nova', eu, outro, id: m.id, de: 'eu' });
	enfileirar(m);
}

export async function mandarDeNovo(eu, outro, id) {
	const m = await lerMensagem(eu, outro, id);
	if (!m || enviando.has(id)) return;
	enviando.add(id);
	await mudarEstado(m, 'enviando');
	enfileirar(m); // o mesmo id: se já tinha chegado, o outro lado não repete
}

function enfileirar(m) {
	fila = fila.then(async () => {
		const chegou = await entregar(m).catch(erro => { console.warn('Falha na entrega:', erro); return false; });
		enviando.delete(m.id);
		await mudarEstado(m, chegou ? 'entregue' : 'falhou');
	}).catch(erro => console.error(erro));
}

async function mudarEstado({ eu, outro, id }, estado) {
	const m = await lerMensagem(eu, outro, id);
	if (!m) return; // a conversa foi apagada enquanto isso
	await guardarMensagem({ ...m, estado });
	avisarMudanca({ tipo: 'estado', eu, outro, id });
}

async function entregar(m) {
	const destino = ref(db, `mensagens/${m.outro}/${m.eu}/${m.id}`);
	let desistiu = false;
	const limite = espera(60000).then(() => { desistiu = true; return false; });
	const tentar = async () => {
		for (let i = 1; !desistiu; i++) {
			try {
				const publicaDele = (await get(ref(db, `chaves/${m.outro}`))).val();
				if (!publicaDele) throw new Error('O amigo ainda não tem chave');
				const minha = await minhaChave(m.eu);
				const iv = crypto.getRandomValues(new Uint8Array(12));
				const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(m.id) },
					await chaveComum(m.eu, m.outro, minha.privada, publicaDele), bytes(JSON.stringify(m.conteudo)));
				await onDisconnect(destino).remove(); // se cairmos, não sobra nada no banco
				if (desistiu) return false;
				await set(destino, { c: JSON.stringify({ de: minha.publica, para: publicaDele, iv: paraBase64(iv), d: paraBase64(cifrado) }), ts: serverTimestamp() });
				return esperarRecibo(destino);
			} catch (erro) {
				if (i >= TENTATIVAS) throw erro;
				await espera(2000);
			}
		}
		return false;
	};
	return Promise.race([tentar(), limite]);
}

function esperarRecibo(destino) {
	return new Promise(ok => {
		const soltar = [];
		const fim = chegou => {
			clearTimeout(prazo);
			soltar.forEach(f => f());
			if (!chegou) remove(destino).catch(() => {});
			onDisconnect(destino).cancel().catch(() => {});
			ok(chegou);
		};
		const prazo = setTimeout(() => fim(false), LIMITE_RECIBO_MS);
		// Se a nossa conexão cair, o servidor apaga a mensagem sozinho: isso não é recibo.
		soltar.push(onValue(ref(db, '.info/connected'), snap => { if (snap.val() === false) fim(false); }));
		soltar.push(onValue(destino, snap => { if (!snap.exists()) fim(true); }, () => fim(false)));
	});
}

// ---------- Receber ----------
export function receberMensagens(eu) {
	const tratando = new Set();
	return onValue(ref(db, `mensagens/${eu}`), snap => {
		snap.forEach(remetente => {
			remetente.forEach(item => {
				if (tratando.has(item.key)) return;
				tratando.add(item.key);
				receber(eu, remetente.key, item.key, item.val())
					.then(aceita => aceita && remove(item.ref)) // só apaga do banco depois de guardar aqui
					.catch(erro => console.warn('Mensagem ignorada:', erro))
					.finally(() => tratando.delete(item.key));
			});
		});
	}, () => {});
}

async function receber(eu, outro, id, { c }) {
	const { de, para, iv, d } = JSON.parse(c);
	const minha = await minhaChave(eu);
	if (para !== minha.publica) return false; // é para outro aparelho desta conta
	if (await lerMensagem(eu, outro, id)) return true; // repetida, ou outra aba guardou antes
	const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(iv), additionalData: bytes(id) },
		await chaveComum(eu, outro, minha.privada, de), deBase64(d));
	const conteudo = conferir(JSON.parse(new TextDecoder().decode(claro)));
	if (!conteudo) return true; // formato desconhecido: descarta
	await guardarMensagem({ eu, outro, id, n: instante(), de: 'outro', conteudo, nova: 1 });
	avisarMudanca({ tipo: 'nova', eu, outro, id, de: 'outro' });
	return true;
}

// O que vem do outro lado não é confiável: só passam os campos e formatos conhecidos.
function conferir(m) {
	const base64 = t => typeof t === 'string' && /^[A-Za-z0-9+/]+=*$/.test(t);
	if (m?.type === 'text' && typeof m.text === 'string' && m.text) return { type: 'text', text: m.text.slice(0, 20000) };
	if (m?.type === 'image' && base64(m.data)) {
		return { type: 'image', data: m.data, caption: String(m.caption || '').slice(0, 20000) };
	}
	if (m?.type === 'audio' && base64(m.data) && /^audio\/[\w.+-]+(;\s*codecs=[\w.,"-]+)?$/.test(m.mime)) {
		const peaks = (Array.isArray(m.peaks) ? m.peaks : []).slice(0, 60).map(p => Math.min(1, Math.max(0, Number(p) || 0)));
		return { type: 'audio', data: m.data, mime: m.mime, duration: Math.min(999, Math.max(0, Math.round(Number(m.duration) || 0))), peaks };
	}
	return null;
}

export const resumo = ({ conteudo }) => conteudo.type === 'text' ? conteudo.text : conteudo.type === 'image' ? conteudo.caption || 'Foto' : 'Áudio';

function paraBase64(buffer) {
	const dados = new Uint8Array(buffer);
	let texto = '';
	for (let i = 0; i < dados.length; i += 32768) texto += String.fromCharCode(...dados.subarray(i, i + 32768));
	return btoa(texto);
}
const deBase64 = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
