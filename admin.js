// admin.js - Painel de denúncias. Quem manda são as regras do banco: sem
// admins/<uid> = true, esta página não consegue ler nem mudar nada.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-app.js";
import { initializeAuth, browserSessionPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, browserPopupRedirectResolver } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
import { getDatabase, ref, get, update, onValue } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { firebaseConfig } from "./firebase.js";

// App separado: o login de administrador não troca a conta anônima do chat neste navegador.
const app = initializeApp(firebaseConfig, 'admin');
const auth = initializeAuth(app, { persistence: browserSessionPersistence });
const db = getDatabase(app);

const MOTIVOS = { menor: 'Envolve menor', nudez: 'Nudez', assedio: 'Assédio', odio: 'Discurso de ódio', golpe: 'Golpe ou spam', outro: 'Outro' };
const LIMITE_SUSPENSAO = 5; // os mesmos valores de database.rules.json
const UM_DIA_MS = 86400000;

const $ = id => document.getElementById(id);
const dados = { denuncias: null, contagem: null, banidos: null, denuncias_perfis: null };
let aba = 'pendentes';
let ouvintes = [];

const data = ts => new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const apelido = uid => `#${uid.slice(-6)}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function mostrar(tela) {
	for (const id of ['carregando', 'login', 'sem-acesso', 'painel']) $(id).hidden = id !== tela;
	$('sair').hidden = tela === 'login' || tela === 'carregando';
}

// ---------- Acesso ----------
onAuthStateChanged(auth, async usuario => {
	ouvintes.splice(0).forEach(parar => parar());
	for (const no in dados) dados[no] = null;
	$('lista').replaceChildren();
	if (!usuario) return mostrar('login');

	mostrar('carregando');
	try {
		const admin = (await get(ref(db, `admins/${usuario.uid}`))).val() === true;
		if (!admin) {
			$('meu-codigo').textContent = usuario.uid;
			return mostrar('sem-acesso');
		}
	} catch (erro) {
		console.error(erro);
		$('carregando').textContent = 'Não foi possível verificar o acesso. Confira se as regras novas foram publicadas no Firebase e recarregue a página.';
		return;
	}
	mostrar('painel');
	for (const no in dados) {
		ouvintes.push(onValue(ref(db, no), snap => {
			dados[no] = snap.val() || {};
			desenhar();
		}, falhou));
	}
});

$('login').addEventListener('submit', async e => {
	e.preventDefault();
	const botao = $('login').querySelector('button');
	$('erro-login').textContent = '';
	botao.disabled = true;
	try {
		await signInWithEmailAndPassword(auth, $('email').value.trim(), $('senha').value);
		$('senha').value = '';
	} catch (erro) {
		console.error(erro);
		$('erro-login').textContent = {
			'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos.',
			'auth/operation-not-allowed': 'Ative o login por E-mail/senha no console do Firebase.',
			'auth/network-request-failed': 'Sem conexão. Verifique sua internet.'
		}[erro.code] || 'E-mail ou senha incorretos.';
	} finally {
		botao.disabled = false;
	}
});

$('entrar-google').addEventListener('click', async () => {
	$('erro-login').textContent = '';
	try {
		await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver);
	} catch (erro) {
		console.error(erro);
		if (!/popup-closed|cancelled-popup/.test(erro.code)) $('erro-login').textContent = 'Não deu para entrar com o Google.';
	}
});

$('sair').addEventListener('click', () => signOut(auth));
$('copiar').addEventListener('click', async () => {
	await navigator.clipboard.writeText($('meu-codigo').textContent);
	$('copiar').textContent = 'Copiado';
});

function falhou(erro) {
	console.error(erro);
	$('erro-painel').textContent = 'Não deu para concluir. Verifique sua internet e se as regras novas foram publicadas.';
}

// ---------- Lista ----------
function desenhar() {
	if (Object.values(dados).includes(null)) return; // ainda chegando

	// Quantas denúncias cada pessoa fez: ajuda a notar quem denuncia todo mundo.
	const feitas = {};
	for (const grupo of Object.values(dados.denuncias)) for (const quem in grupo) feitas[quem] = (feitas[quem] || 0) + 1;

	const pessoas = [...new Set([...Object.keys(dados.denuncias), ...Object.keys(dados.banidos)])].map(uid => {
		const denuncias = Object.entries(dados.denuncias[uid] || {}).map(([quem, d]) => ({ quem, ...d })).sort((a, b) => b.ts - a.ts);
		const { n = 0, ts = 0, menor: alerta = 0 } = dados.contagem[uid] || {};
		const fim = Math.max(n >= LIMITE_SUSPENSAO ? ts : 0, alerta) + UM_DIA_MS;
		return {
			uid, denuncias,
			banido: !!dados.banidos[uid],
			menor: denuncias.filter(d => d.motivo === 'menor').length,
			suspensoAte: fim > Date.now() ? fim : 0
		};
	});
	// Primeiro o que envolve menor, depois quem tem mais denúncias, depois as mais recentes.
	pessoas.sort((a, b) => b.menor - a.menor || b.denuncias.length - a.denuncias.length || (b.denuncias[0]?.ts || 0) - (a.denuncias[0]?.ts || 0));

	const grupos = { pendentes: pessoas.filter(p => !p.banido), banidos: pessoas.filter(p => p.banido), perfis: Object.entries(dados.denuncias_perfis) };
	document.querySelectorAll('[data-aba]').forEach(botao => {
		botao.setAttribute('aria-pressed', botao.dataset.aba === aba);
		botao.querySelector('span').textContent = `(${grupos[botao.dataset.aba].length})`;
	});

	const abertos = new Set([...document.querySelectorAll('#lista details[open]')].map(d => d.dataset.uid));
	$('lista').replaceChildren(...grupos[aba].map(p => aba === 'perfis' ? cartaoPerfil(p) : cartao(p, feitas, abertos.has(p.uid))));
	$('vazio').hidden = grupos[aba].length > 0;
	$('vazio').textContent = { pendentes: 'Nenhuma denúncia para analisar.', banidos: 'Ninguém foi banido.', perfis: 'Nenhum perfil denunciado.' }[aba];
}

function el(tag, classe, ...filhos) {
	const e = document.createElement(tag);
	if (classe) e.className = classe;
	e.append(...filhos);
	return e;
}

function cartao({ uid, denuncias, banido, menor, suspensoAte }, feitas, aberto) {
	const topo = el('div', 'pessoa-topo', el('h2', '', `Pessoa ${apelido(uid)}`), el('span', 'selo', plural(denuncias.length, 'denúncia', 'denúncias')));
	if (menor) topo.append(el('span', 'selo grave', 'Envolve menor'));
	if (suspensoAte && !banido) topo.append(el('span', 'selo', `Suspensa até ${data(suspensoAte)}`));
	const li = el('li', 'pessoa', topo);

	if (denuncias.length) {
		const totais = {};
		for (const d of denuncias) totais[d.motivo] = (totais[d.motivo] || 0) + 1;
		li.append(el('p', 'motivos', Object.entries(totais).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${MOTIVOS[m] || m}: ${n}`).join(', ')));
		li.append(el('p', 'detalhe', `Última em ${data(denuncias[0].ts)}`));
		const detalhes = el('details', '', el('summary', '', 'Ver cada denúncia'),
			el('ul', 'detalhe', ...denuncias.map(d => el('li', '', `${data(d.ts)}: ${MOTIVOS[d.motivo] || d.motivo}, por ${apelido(d.quem)} (fez ${plural(feitas[d.quem], 'denúncia', 'denúncias')} ao todo)`))),
			el('p', 'detalhe', `Código completo: ${uid}`));
		detalhes.dataset.uid = uid;
		detalhes.open = aberto;
		li.append(detalhes);
	} else {
		li.append(el('p', 'detalhe', `Código completo: ${uid}`));
	}

	const acoes = el('div', 'acoes');
	const comCopia = denuncias.filter(d => d.copia).length;
	if (comCopia) topo.append(el('span', 'selo', plural(comCopia, 'conversa', 'conversas')));
	const acao = (texto, classe, ...confirmacao) => {
		const b = el('button', classe, texto);
		b.type = 'button';
		b.addEventListener('click', () => confirmar(...confirmacao, texto));
		acoes.append(b);
	};
	const apagar = { [`denuncias/${uid}`]: null, [`contagem/${uid}`]: null, [`conversas/${uid}`]: null };
	if (banido) {
		acao('Desbanir', 'botao botao-suave', { [`banidos/${uid}`]: null }, `Desbanir ${apelido(uid)}?`, 'A pessoa volta a poder conversar. As denúncias continuam na lista.');
		if (denuncias.length) acao('Apagar denúncias', 'botao botao-suave', apagar, `Apagar as denúncias de ${apelido(uid)}?`, 'Elas e as conversas enviadas são apagadas de vez. A pessoa continua banida.');
	} else {
		acao('Banir', comCopia ? 'botao botao-suave' : 'botao', { [`banidos/${uid}`]: true }, `Banir ${apelido(uid)}?`, 'A pessoa não consegue mais entrar em conversas. Dá para desfazer na aba Banidos.');
		acao('Descartar', 'botao botao-suave', apagar, `Descartar as denúncias de ${apelido(uid)}?`, 'Elas e as conversas enviadas são apagadas de vez, e a suspensão, se houver, acaba.');
	}
	if (comCopia) {
		const b = el('button', 'botao botao-suave', 'Baixar para análise');
		b.type = 'button';
		b.addEventListener('click', () => baixar(uid, denuncias).catch(falhou));
		const ver = el('button', 'botao', comCopia > 1 ? 'Ver conversas' : 'Ver conversa');
		ver.type = 'button';
		ver.addEventListener('click', () => abrirConversas(uid, denuncias.filter(d => d.copia)));
		acoes.prepend(ver);
		acoes.append(b);
	}
	li.append(acoes);
	return li;
}

function cartaoPerfil([arroba, denuncias]) {
	const texto = el('div', 'perfil-denunciado', 'Carregando…');
	const acoes = el('div', 'acoes');
	const acao = (rotulo, classe, ...confirmacao) => {
		const b = el('button', classe, rotulo);
		b.type = 'button';
		b.addEventListener('click', () => confirmar(...confirmacao, rotulo));
		acoes.append(b);
	};
	acao('Remover perfil', 'botao', { [`perfis/${arroba}`]: { bloqueado: true }, [`denuncias_perfis/${arroba}`]: null }, `Remover o perfil @${arroba}?`, 'Nome, foto e biografia são apagados, e o dono não consegue refazer este perfil.');
	acao('Manter', 'botao botao-suave', { [`denuncias_perfis/${arroba}`]: null }, `Manter o perfil @${arroba}?`, 'O perfil continua no ar, e as denúncias dele são apagadas.');
	get(ref(db, `perfis/${arroba}`)).then(snap => {
		const p = snap.val();
		if (!p || p.bloqueado) return texto.replaceChildren('Este perfil não existe mais.');
		texto.replaceChildren(el('p', 'motivos', String(p.nome)), el('p', '', String(p.bio || 'Sem biografia.')));
		const midia = lerMidia({ mime: 'image/jpeg', base64: String(p.foto || '').split(',')[1] }).midia;
		if (midia) texto.append(botaoMidia(midia));
	}).catch(falhou);
	return el('li', 'pessoa', el('div', 'pessoa-topo', el('h2', '', `@${arroba}`), el('span', 'selo', plural(Object.keys(denuncias).length, 'denúncia', 'denúncias'))), texto, acoes);
}

document.querySelectorAll('[data-aba]').forEach(botao => botao.addEventListener('click', () => {
	aba = botao.dataset.aba;
	desenhar();
}));

// ---------- Conversas enviadas ----------
// Tudo veio do navegador de quem denunciou: conferir o formato e nunca tratar como HTML.
// SVG fica de fora de propósito.
const MIME_ACEITO = /^(image\/(jpeg|png|webp|gif)|(audio|video)\/[\w.+-]+(;\s*codecs=[\w.,"+-]+)?)$/i;

function lerMidia(midia) {
	if (!midia || !MIME_ACEITO.test(midia.mime) || !/^[A-Za-z0-9+/]+=*$/.test(midia.base64)) return {};
	return { midia: { mime: midia.mime, base64: midia.base64 } };
}

function lerConversa(json) {
	try {
		return JSON.parse(json).map(m => ({ de: m.de === 'denunciante' ? 'denunciante' : 'denunciado', texto: String(m.texto), seg: Number(m.seg) || 0, ...lerMidia(m.midia) }));
	} catch {
		return [];
	}
}

const relogio = seg => `${Math.floor(seg / 60)}:${String(Math.floor(seg % 60)).padStart(2, '0')}`;
const NOME_MIDIA = { image: 'foto', audio: 'áudio', video: 'vídeo' };

// A mídia só aparece com um toque: pode ser chocante.
function botaoMidia({ mime, base64 }) {
	const tipo = mime.split('/')[0].toLowerCase();
	const b = el('button', 'botao botao-suave', `Mostrar ${NOME_MIDIA[tipo]}`);
	b.type = 'button';
	b.addEventListener('click', () => {
		const m = el(tipo === 'image' ? 'img' : tipo);
		if (tipo === 'image') m.alt = 'Foto enviada na conversa';
		else m.controls = true;
		m.addEventListener('error', () => m.replaceWith(`Não foi possível abrir este ${NOME_MIDIA[tipo]}.`.replace('este foto', 'esta foto')));
		m.src = `data:${mime};base64,${base64}`;
		b.replaceWith(m);
	});
	return b;
}

function balao({ de, texto, seg, midia }) {
	const li = el('li', de, el('strong', '', `${de === 'denunciado' ? 'Denunciado' : 'Denunciante'}, ${relogio(seg)}`));
	if (midia) {
		li.append(botaoMidia(midia));
		texto = texto.replace(/^\[(foto|áudio)\]\s*/, ''); // sobra só a legenda
	}
	if (texto) li.append(el('span', '', texto));
	return li;
}

let aberta = { uid: '', lista: [], i: 0 };

function abrirConversas(uid, lista) {
	aberta = { uid, lista, i: 0 };
	$('erro-painel').textContent = '';
	$('navegar').hidden = lista.length < 2;
	$('conversa').showModal();
	mostrarConversa();
}

async function mostrarConversa() {
	const vez = { ...aberta };
	const { uid, lista, i } = vez;
	const d = lista[i];
	$('conversa-posicao').textContent = `${i + 1} de ${lista.length}`;
	$('conversa-anterior').disabled = i === 0;
	$('conversa-proxima').disabled = i === lista.length - 1;
	$('conversa-detalhe').textContent = `${MOTIVOS[d.motivo] || d.motivo}, em ${data(d.ts)}`;
	$('mensagens').replaceChildren(el('li', 'nota', 'Carregando…'));
	let itens;
	try {
		itens = lerConversa((await get(ref(db, `conversas/${uid}/${d.quem}`))).val()).map(balao);
	} catch (erro) {
		console.error(erro);
		itens = [];
	}
	if (aberta.uid !== uid || aberta.i !== i || !$('conversa').open) return; // já mudou de conversa
	$('mensagens').replaceChildren(...(itens.length ? itens : [el('li', 'nota', 'Não foi possível ler esta conversa.')]));
}

$('conversa-anterior').addEventListener('click', () => { aberta.i--; mostrarConversa(); });
$('conversa-proxima').addEventListener('click', () => { aberta.i++; mostrarConversa(); });
$('conversa').addEventListener('close', () => $('mensagens').replaceChildren()); // para áudio e libera memória

// Um arquivo por caso, sem os códigos das pessoas, para analisar fora daqui.
async function baixar(uid, denuncias) {
	$('erro-painel').textContent = '';
	const conversas = (await get(ref(db, `conversas/${uid}`))).val() || {};
	const caso = {
		caso: uid.slice(-6),
		denuncias: denuncias.map(d => ({
			motivo: d.motivo,
			data: new Date(d.ts).toISOString(),
			conversa: d.copia ? lerConversa(conversas[d.quem]) : null
		}))
	};
	const link = el('a');
	link.href = URL.createObjectURL(new Blob([JSON.stringify(caso, null, 2)], { type: 'application/json' }));
	link.download = `caso-${caso.caso}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// ---------- Ações ----------
let mudancas = null;

function confirmar(novas, titulo, texto, botao) {
	mudancas = novas;
	$('confirmar-titulo').textContent = titulo;
	$('confirmar-texto').textContent = texto;
	$('confirmar-sim').textContent = botao;
	$('confirmar').returnValue = '';
	$('confirmar').showModal();
}

$('confirmar').addEventListener('close', () => {
	if ($('confirmar').returnValue !== 'sim') return;
	$('erro-painel').textContent = '';
	update(ref(db), mudancas).catch(falhou);
});

setInterval(() => { if (!$('painel').hidden) desenhar(); }, 60000); // tira suspensões vencidas
