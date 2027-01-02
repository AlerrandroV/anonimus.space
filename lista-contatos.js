// lista-contatos.js - Página de amigos: pedidos, quem está online e a última mensagem de cada conversa.
import { ouvir, ouvirOnline, aceitarContato, recusarContato, removerContato, linkDaConversa, temConta } from './contatos.js';
import { lerPerfilLocal } from './perfil-local.js';
import { ficarOnline } from './presenca.js';
import { aoMudarConversas, resumo } from './mensageiro.js';
import { lerConversa, contarNovas, lerPessoas, guardarPessoa, esquecerPessoa } from './historico.js';
import { entrar } from './firebase.js';

const $ = id => document.getElementById(id);
const CHAVE_OFFLINE = 'anonimus_mostrar_offline';
const online = {};
const pararOnline = {};
let eu = null;
let pedidos = null;
let contatos = null;
let conta = false;

function el(tag, classe, ...filhos) {
	const e = document.createElement(tag);
	if (classe) e.className = classe;
	e.append(...filhos);
	return e;
}

function icone(nome) {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('class', 'icone');
	svg.setAttribute('aria-hidden', 'true');
	const use = document.createElementNS(ns, 'use');
	use.setAttribute('href', `icones.svg#${nome}`);
	svg.append(use);
	return svg;
}

function botao(conteudo, classe, acao) {
	const b = el('button', classe, conteudo);
	b.type = 'button';
	b.addEventListener('click', async () => {
		b.disabled = true;
		$('erro').textContent = '';
		try {
			await acao();
		} catch (erro) {
			console.error(erro);
			$('erro').textContent = 'Não deu certo. Verifique sua internet e tente de novo.';
		} finally {
			b.disabled = false;
		}
	});
	return b;
}

function foto(url) {
	const dentro = el('span', '', icone('user'));
	if (url) {
		const img = el('img');
		img.src = url;
		img.alt = '';
		dentro.replaceChildren(img);
	}
	return el('span', 'foto-contato', dentro);
}

function quando(n) {
	const data = new Date(n);
	return data.toDateString() === new Date().toDateString()
		? data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
		: data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function linhaDoAmigo({ uid, nome, foto: url, amigo, ultima, novas }) {
	const situacao = !amigo ? 'Não é mais seu amigo' : online[uid] ? 'Online' : 'Offline';
	const previa = ultima ? `${situacao} · ${ultima.de === 'eu' ? 'Você: ' : ''}${resumo(ultima)}` : situacao;
	const link = el('a', `pessoa${online[uid] && amigo ? ' online' : ''}${novas ? ' com-novas' : ''}`, foto(url), el('strong', '', nome), el('span', 'quando', ultima ? quando(ultima.n) : ''), el('span', 'previa', previa));
	link.href = linkDaConversa(uid);
	if (novas) {
		const total = el('span', 'novas', String(novas));
		total.setAttribute('aria-label', novas === 1 ? '1 mensagem nova' : `${novas} mensagens novas`);
		link.append(total);
	}
	const remover = botao(icone('x'), 'botao-icone', () => confirmarRemocao(uid, nome, amigo));
	remover.setAttribute('aria-label', `Remover ${nome}`);
	return el('li', '', link, remover);
}

// Várias mudanças seguidas viram um desenho só, e nunca dois ao mesmo tempo.
let desenhando = null;
let pendente = false;
function desenhar() {
	if (desenhando) { pendente = true; return; }
	desenhando = desenharAgora().catch(falhou).finally(() => {
		desenhando = null;
		if (pendente) { pendente = false; desenhar(); }
	});
}

async function desenharAgora() {
	if (!pedidos || !contatos) return;
	const [novas, guardadas] = await Promise.all([contarNovas(eu), lerPessoas(eu)]);
	// Quem deixou de ser amigo continua na lista enquanto houver conversa guardada aqui.
	const todos = Object.entries(contatos).map(([uid, c]) => ({ uid, ...c, amigo: true }))
		.concat(guardadas.filter(p => !contatos[p.outro]).map(p => ({ uid: p.outro, nome: p.nome, foto: p.foto, amigo: false })));
	await Promise.all(todos.map(async p => {
		[p.ultima] = await lerConversa(eu, p.uid, 1);
		p.novas = novas[p.uid] || 0;
		p.online = p.amigo && !!online[p.uid];
	}));
	const amigos = todos.filter(p => p.amigo || p.ultima)
		.sort((a, b) => b.online - a.online || (b.ultima?.n || 0) - (a.ultima?.n || 0) || a.nome.localeCompare(b.nome));
	const visiveis = $('mostrar-offline').checked ? amigos : amigos.filter(p => p.online);
	const ocultos = amigos.filter(p => !visiveis.includes(p));

	const listaPedidos = Object.entries(pedidos).sort(([, a], [, b]) => b.ts - a.ts);
	$('lista-pedidos').replaceChildren(...listaPedidos.map(([uid, p]) => el('li', '',
		el('div', 'pessoa', foto(p.foto), el('strong', '', p.nome), el('span', 'previa', 'Quer manter contato')),
		el('div', 'acoes-contato',
			botao('Recusar', 'botao botao-suave', () => recusarContato(uid)),
			botao('Aceitar', 'botao', () => aceitarContato(uid, lerPerfilLocal()))))));

	// Redesenhar não pode tirar o foco de quem navega pelo teclado.
	const focado = document.activeElement?.closest?.('#lista-contatos') && document.activeElement;
	const marca = focado && [focado.getAttribute('href'), focado.getAttribute('aria-label')];
	$('lista-contatos').replaceChildren(...visiveis.map(linhaDoAmigo));
	if (marca) [...$('lista-contatos').querySelectorAll('a, button')].find(e => e.getAttribute('href') === marca[0] && e.getAttribute('aria-label') === marca[1])?.focus();

	const comNovas = ocultos.filter(p => p.novas).length;
	$('ocultos').textContent = !ocultos.length ? '' : [
		visiveis.length ? '' : 'Nenhum amigo online agora.',
		ocultos.length === 1 ? '1 amigo offline oculto' : `${ocultos.length} amigos offline ocultos`,
		comNovas ? `(${comNovas} com mensagens novas)` : ''
	].filter(Boolean).join(' ');

	$('estado').textContent = '';
	$('pedidos').hidden = !listaPedidos.length;
	$('contatos').hidden = $('nota-amigos').hidden = !amigos.length;
	$('vazio').hidden = listaPedidos.length + amigos.length > 0;
	$('sem-conta').hidden = conta || !amigos.length;
}

function confirmarRemocao(uid, nome, amigo) {
	$('confirmar-titulo').textContent = `Remover ${nome}?`;
	$('confirmar-texto').textContent = amigo
		? 'Vocês deixam de ser amigos dos dois lados, e a conversa some deste aparelho. Para voltar, só se encontrando de novo no chat.'
		: 'A conversa some deste aparelho, e não dá para recuperar.';
	$('confirmar').returnValue = '';
	$('confirmar').showModal();
	return new Promise((ok, falha) => {
		$('confirmar').addEventListener('close', async () => {
			if ($('confirmar').returnValue !== 'sim') return ok();
			try {
				if (amigo) await removerContato(uid);
				await esquecerPessoa(eu, uid);
				desenhar();
				ok();
			} catch (erro) { falha(erro); }
		}, { once: true });
	});
}

function acompanharAmigos() {
	for (const uid in pararOnline) if (!contatos[uid]) {
		pararOnline[uid]();
		delete pararOnline[uid];
		delete online[uid];
	}
	for (const uid in contatos) {
		guardarPessoa(eu, uid, contatos[uid]).catch(erro => console.warn(erro));
		pararOnline[uid] ||= ouvirOnline(uid, sim => {
			online[uid] = sim;
			desenhar();
		});
	}
}

function falhou(erro) {
	console.error(erro);
	$('estado').textContent = 'Não deu para carregar seus amigos. Recarregue a página.';
}

$('mostrar-offline').checked = localStorage.getItem(CHAVE_OFFLINE) !== 'nao';
$('mostrar-offline').addEventListener('change', e => {
	localStorage.setItem(CHAVE_OFFLINE, e.target.checked ? 'sim' : 'nao');
	desenhar();
});

(async () => {
	conta = await temConta();
	eu = await entrar();
	aoMudarConversas(m => { if (m.eu === eu) desenhar(); });
	await ouvir('pedidos', v => { pedidos = v; desenhar(); }, falhou);
	await ouvir('contatos', v => { contatos = v; acompanharAmigos(); desenhar(); }, falhou);
	await ficarOnline();
})().catch(falhou);
