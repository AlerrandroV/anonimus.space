// lista-contatos.js - Página de contatos: pedidos pendentes, quem está online e o botão de chamar.
import { ouvir, ouvirOnline, aceitarContato, recusarContato, removerContato, abrirConversa, temConta } from './contatos.js';
import { lerPerfilLocal } from './perfil-local.js';
import { ficarOnline } from './presenca.js';

const $ = id => document.getElementById(id);
const dados = { pedidos: null, contatos: null };
const online = {};
let pararOnline = {};
let conta = false;

function el(tag, classe, ...filhos) {
	const e = document.createElement(tag);
	if (classe) e.className = classe;
	e.append(...filhos);
	return e;
}

function botao(rotulo, classe, acao) {
	const b = el('button', classe, rotulo);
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

function pessoa({ nome, foto }, situacao, ...acoes) {
	const icone = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icone.setAttribute('class', 'icone');
	icone.setAttribute('aria-hidden', 'true');
	const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
	use.setAttribute('href', 'icones.svg#user');
	icone.append(use);
	const moldura = el('span', 'foto-contato', icone);
	if (foto) {
		const img = el('img');
		img.src = foto;
		img.alt = '';
		moldura.append(img);
	}
	return el('li', '', moldura, el('div', '', el('strong', '', nome), situacao), el('div', 'acoes-contato', ...acoes));
}

const textoOnline = (e, sim) => {
	e.className = `situacao${sim ? ' online' : ''}`;
	e.textContent = sim ? 'Online agora' : 'Offline';
};

function desenhar() {
	if (!dados.pedidos || !dados.contatos) return;
	const pedidos = Object.entries(dados.pedidos).sort(([, a], [, b]) => b.ts - a.ts);
	const contatos = Object.entries(dados.contatos).sort(([x, a], [y, b]) => !!online[y] - !!online[x] || a.nome.localeCompare(b.nome));

	$('lista-pedidos').replaceChildren(...pedidos.map(([uid, p]) => pessoa(p, el('span', 'situacao', 'Quer manter contato'),
		botao('Recusar', 'botao botao-suave', () => recusarContato(uid)),
		botao('Aceitar', 'botao', () => aceitarContato(uid, lerPerfilLocal())))));

	$('lista-contatos').replaceChildren(...contatos.map(([uid, c]) => {
		const situacao = el('span');
		textoOnline(situacao, online[uid]);
		return pessoa(c, situacao,
			botao('Remover', 'botao botao-suave', () => confirmarRemocao(uid, c.nome)),
			botao('Chamar', 'botao', () => abrirConversa(uid, c.nome)));
	}));

	$('estado').textContent = '';
	$('pedidos').hidden = !pedidos.length;
	$('contatos').hidden = !contatos.length;
	$('vazio').hidden = pedidos.length + contatos.length > 0;
	$('sem-conta').hidden = conta || !contatos.length;
}

function confirmarRemocao(uid, nome) {
	$('confirmar-titulo').textContent = `Remover ${nome}?`;
	$('confirmar').returnValue = '';
	$('confirmar').showModal();
	return new Promise((ok, falha) => {
		$('confirmar').addEventListener('close', () => {
			if ($('confirmar').returnValue !== 'sim') return ok();
			removerContato(uid).then(ok, falha);
		}, { once: true });
	});
}

function acompanharOnline() {
	for (const uid in pararOnline) if (!dados.contatos[uid]) {
		pararOnline[uid]();
		delete pararOnline[uid];
		delete online[uid];
	}
	for (const uid in dados.contatos) if (!pararOnline[uid]) {
		pararOnline[uid] = ouvirOnline(uid, sim => {
			online[uid] = sim;
			desenhar();
		});
	}
}

function falhou(erro) {
	console.error(erro);
	$('estado').textContent = 'Não deu para carregar seus contatos. Recarregue a página.';
}

(async () => {
	conta = await temConta();
	await ouvir('pedidos', v => { dados.pedidos = v; desenhar(); }, falhou);
	await ouvir('contatos', v => { dados.contatos = v; acompanharOnline(); desenhar(); }, falhou);
	await ficarOnline();
})().catch(falhou);
