// script.js - Tela inicial: o perfil (um só, para o chat e para o @) e a entrada no chat.
import { ligarFoto } from './foto.js';
import { lerPerfilLocal, guardarPerfilLocal } from './perfil-local.js';
import { contaAtual, meuPerfil, arrobaLivre, salvarPerfil, limparArroba, mensagemDeErro, FORMATO_ARROBA } from './conta.js';

const $ = id => document.getElementById(id);

const form = $('match-form');
const aceite = $('terms-checkbox');
const erroTermos = $('terms-error');
const nome = $('input-nickname');
const mexeu = new Set(); // o que foi alterado antes de a conta terminar de carregar

// ---------- Perfil neste navegador ----------
const local = lerPerfilLocal();
let foto = local.avatar;
nome.value = local.name;
$('hide-ip').checked = local.privado !== false;
for (const [campo, valor] of [['genero', local.gender], ['interesse', local.interest]]) {
	const opcao = form.querySelector(`input[name="${campo}"][value="${valor}"]`);
	if (opcao) opcao.checked = true;
}

function perfilDaTela() {
	const dados = new FormData(form);
	return {
		name: nome.value.trim() || 'Anônimo',
		avatar: foto,
		gender: dados.get('genero'),
		interest: dados.get('interesse'),
		privado: $('hide-ip').checked
	};
}
const guardar = () => guardarPerfilLocal(perfilDaTela());

const mostrarFoto = ligarFoto({
	botao: $('btn-profile-pic'), remover: $('btn-remove-pic'), entrada: $('input-profile-pic'), avatar: $('btn-avatar'),
	aoMudar: nova => {
		foto = nova;
		mexeu.add('foto');
		guardar();
		publicar();
	}
});
mostrarFoto(foto);

form.addEventListener('change', e => {
	if ([$('arroba'), $('bio'), aceite, $('input-profile-pic')].includes(e.target)) return;
	guardar();
	if (e.target === nome) publicar();
});
nome.addEventListener('input', () => mexeu.add('nome'));

// ---------- Perfil público, só para quem entrou na conta ----------
let conta = false;
let perfil = null; // como está salvo no banco
let salvando = Promise.resolve();

function situacao(texto, erro = false) {
	$('perfil-situacao').textContent = texto;
	$('perfil-situacao').classList.toggle('erro', erro);
}

// Um salvamento por vez, sempre com o que está na tela: o último vale.
function publicar(arroba = perfil?.arroba) {
	if (!conta || !arroba) return salvando;
	salvando = salvando.then(async () => {
		situacao('Salvando…');
		try {
			const novo = { arroba, nome: nome.value.trim() || arroba, bio: $('bio').value.trim(), foto };
			await salvarPerfil(novo, perfil);
			perfil = novo;
			mostrarPerfil();
			situacao('Perfil salvo');
			return true;
		} catch (erro) {
			console.error(erro);
			situacao(mensagemDeErro(erro), true);
			return false;
		}
	});
	return salvando;
}

function mostrarPerfil() {
	$('conta-campos').hidden = !conta;
	$('campo-bio').hidden = !perfil;
	$('ver-perfil').hidden = !perfil;
	if (perfil) $('ver-perfil').href = `perfil.html?u=${perfil.arroba}`;
	contarBio();
	conferirBotao();
}

function contarBio() {
	$('bio-conta').textContent = `${$('bio').value.length} de 160`;
}
$('bio').addEventListener('input', contarBio);
$('bio').addEventListener('change', () => publicar());

async function carregarConta() {
	if (!await contaAtual()) return;
	const salvo = await meuPerfil();
	if (salvo?.bloqueado) return; // as configurações explicam
	conta = true;
	perfil = salvo;
	if (perfil) {
		// O que está na conta vale em todos os aparelhos.
		if (!mexeu.has('nome')) nome.value = perfil.nome;
		if (!mexeu.has('foto')) mostrarFoto(foto = perfil.foto || '');
		$('arroba').value = perfil.arroba;
		$('bio').value = perfil.bio || '';
		guardar();
	}
	mostrarPerfil();
	if (perfil && mexeu.size) publicar();
}
carregarConta().catch(erro => {
	console.error(erro);
	$('conta-campos').hidden = false;
	$('campo-arroba').hidden = true;
	situacao('Não deu para carregar seu perfil. Recarregue a página.', true);
});

// ---------- @ ----------
const AJUDA_ARROBA = 'De 3 a 20 letras sem acento, números ou _';
const FORA_DO_FORMATO = 'Use de 3 a 20 letras sem acento, números ou _, sem espaços.';
const arrobaDigitado = () => limparArroba($('arroba').value);
let conferir;

function marcarArroba(texto, erro) {
	$('arroba-ajuda').textContent = texto;
	$('arroba-ajuda').classList.toggle('erro', erro);
	if (erro) $('arroba').setAttribute('aria-invalid', 'true');
	else $('arroba').removeAttribute('aria-invalid');
}
// Trocar o @ libera o antigo para outra pessoa, então nunca acontece sozinho.
function conferirBotao() {
	$('btn-arroba').textContent = perfil ? 'Trocar' : 'Criar';
	$('btn-arroba').hidden = !!perfil && arrobaDigitado() === perfil.arroba;
}
$('arroba').addEventListener('blur', () => {
	if (arrobaDigitado() && !FORMATO_ARROBA.test(arrobaDigitado())) marcarArroba(FORA_DO_FORMATO, true);
});
$('arroba').addEventListener('input', () => {
	clearTimeout(conferir);
	conferirBotao();
	marcarArroba(AJUDA_ARROBA, false);
	const arroba = arrobaDigitado();
	if (!FORMATO_ARROBA.test(arroba) || arroba === perfil?.arroba) return;
	conferir = setTimeout(async () => {
		const livre = await arrobaLivre(arroba).catch(() => null);
		if (livre === null || arrobaDigitado() !== arroba) return;
		marcarArroba(livre ? `@${arroba} está livre.` : `@${arroba} já tem dono. Tente outro.`, !livre);
	}, 400);
});
$('arroba').addEventListener('keydown', e => {
	if (e.key !== 'Enter') return;
	e.preventDefault(); // Enter aqui salva o @, não começa uma conversa
	if (!$('btn-arroba').hidden) $('btn-arroba').click();
});
$('btn-arroba').addEventListener('click', async () => {
	if (!FORMATO_ARROBA.test(arrobaDigitado())) {
		$('arroba').focus();
		marcarArroba(FORA_DO_FORMATO, true);
		return;
	}
	clearTimeout(conferir);
	$('btn-arroba').disabled = true;
	if (await publicar(arrobaDigitado())) {
		$('arroba').value = perfil.arroba;
		marcarArroba(AJUDA_ARROBA, false);
	}
	$('btn-arroba').disabled = false;
});

// ---------- Entrar no chat ----------
form.addEventListener('submit', async e => {
	e.preventDefault();
	if (!aceite.checked) {
		erroTermos.textContent = 'Marque que concorda com os termos para continuar.';
		aceite.setAttribute('aria-invalid', 'true');
		aceite.focus();
		return;
	}
	guardar();
	sessionStorage.setItem('anonimus_my_data', JSON.stringify(perfilDaTela()));
	// Uma alteração feita agora há pouco ainda pode estar indo para a conta.
	await Promise.race([salvando, new Promise(pronto => setTimeout(pronto, 3000))]);
	window.location.href = 'chat.html';
});

aceite.addEventListener('change', () => {
	erroTermos.textContent = '';
	aceite.removeAttribute('aria-invalid');
});
