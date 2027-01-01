// perfil.js - Perfil público: perfil.html?u=nome, ou anonimus.space/@nome (ver 404.html).
import { lerPerfil, denunciarPerfil, limparArroba, FORMATO_ARROBA } from './conta.js';

const $ = id => document.getElementById(id);
const arroba = limparArroba(new URLSearchParams(location.search).get('u') || '');

async function carregar() {
	const perfil = FORMATO_ARROBA.test(arroba) ? await lerPerfil(arroba) : null;
	if (!perfil || perfil.bloqueado) {
		$('estado').textContent = 'Este perfil não existe.';
		return;
	}
	document.title = `@${arroba} | Anonimus.space`;
	$('nome').textContent = perfil.nome;
	$('arroba').textContent = `@${arroba}`;
	$('bio').textContent = perfil.bio || '';
	if (perfil.foto) {
		$('foto').src = perfil.foto;
		$('foto').alt = `Foto de @${arroba}`;
		$('foto').hidden = false;
	}
	$('estado').hidden = true;
	$('cartao').hidden = false;
}

carregar().catch(erro => {
	console.error(erro);
	$('estado').textContent = 'Não deu para carregar o perfil. Verifique sua internet e recarregue a página.';
});

$('compartilhar').addEventListener('click', async () => {
	const url = `https://anonimus.space/@${arroba}`;
	if (navigator.share) {
		try {
			await navigator.share({ url });
			return;
		} catch (erro) {
			if (erro.name === 'AbortError') return;
		}
	}
	try {
		await navigator.clipboard.writeText(url);
		$('compartilhar').textContent = 'Link copiado';
	} catch {
		$('compartilhar').textContent = url;
	}
});

$('denunciar').addEventListener('click', async () => {
	const botao = $('denunciar');
	if (!botao.dataset.certeza) { // pede um segundo toque
		botao.dataset.certeza = '1';
		botao.textContent = 'Toque de novo para denunciar';
		return;
	}
	botao.disabled = true;
	try {
		await denunciarPerfil(arroba);
		botao.textContent = 'Denúncia enviada';
	} catch (erro) {
		console.error(erro);
		botao.textContent = erro.code === 'PERMISSION_DENIED' ? 'Você já denunciou este perfil' : 'Não deu para enviar. Tente mais tarde.';
	}
});
