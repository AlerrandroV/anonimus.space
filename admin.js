// admin.js - Painel de denúncias. Quem manda são as regras do banco: sem
// admins/<uid> = true, esta página não consegue ler nem mudar nada.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-app.js";
import { initializeAuth, browserSessionPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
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
const dados = { denuncias: null, contagem: null, banidos: null };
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
		const { n = 0, ts = 0 } = dados.contagem[uid] || {};
		return {
			uid, denuncias,
			banido: !!dados.banidos[uid],
			menor: denuncias.filter(d => d.motivo === 'menor').length,
			suspensoAte: n >= LIMITE_SUSPENSAO && ts + UM_DIA_MS > Date.now() ? ts + UM_DIA_MS : 0
		};
	});
	// Primeiro o que envolve menor, depois quem tem mais denúncias, depois as mais recentes.
	pessoas.sort((a, b) => b.menor - a.menor || b.denuncias.length - a.denuncias.length || (b.denuncias[0]?.ts || 0) - (a.denuncias[0]?.ts || 0));

	const grupos = { pendentes: pessoas.filter(p => !p.banido), banidos: pessoas.filter(p => p.banido) };
	document.querySelectorAll('[data-aba]').forEach(botao => {
		botao.setAttribute('aria-pressed', botao.dataset.aba === aba);
		botao.querySelector('span').textContent = `(${grupos[botao.dataset.aba].length})`;
	});

	const abertos = new Set([...document.querySelectorAll('#lista details[open]')].map(d => d.dataset.uid));
	$('lista').replaceChildren(...grupos[aba].map(p => cartao(p, feitas, abertos.has(p.uid))));
	$('vazio').hidden = grupos[aba].length > 0;
	$('vazio').textContent = aba === 'pendentes' ? 'Nenhuma denúncia para analisar.' : 'Ninguém foi banido.';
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
	const acao = (texto, classe, ...confirmacao) => {
		const b = el('button', classe, texto);
		b.type = 'button';
		b.addEventListener('click', () => confirmar(...confirmacao, texto));
		acoes.append(b);
	};
	if (banido) {
		acao('Desbanir', 'botao botao-suave', { [`banidos/${uid}`]: null }, `Desbanir ${apelido(uid)}?`, 'A pessoa volta a poder conversar. As denúncias continuam na lista.');
	} else {
		acao('Banir', 'botao', { [`banidos/${uid}`]: true }, `Banir ${apelido(uid)}?`, 'A pessoa não consegue mais entrar em conversas. Dá para desfazer na aba Banidos.');
		acao('Descartar', 'botao botao-suave', { [`denuncias/${uid}`]: null, [`contagem/${uid}`]: null }, `Descartar as denúncias de ${apelido(uid)}?`, 'Elas são apagadas de vez, e a suspensão, se houver, acaba.');
	}
	li.append(acoes);
	return li;
}

document.querySelectorAll('[data-aba]').forEach(botao => botao.addEventListener('click', () => {
	aba = botao.dataset.aba;
	desenhar();
}));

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
