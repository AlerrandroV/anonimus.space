// config.js - Página de perfil e configurações.
import { ligarFoto } from './foto.js';
import {
	contaAtual, entrarComGoogle, entrarComSenha, meuPerfil, arrobaLivre, salvarPerfil, definirSenha, temSenha, sair, apagarConta,
	limparArroba, mensagemDeErro, FORMATO_ARROBA
} from './conta.js';
import { entrar } from './firebase.js';
import { ficarOnline } from './presenca.js';

const $ = id => document.getElementById(id);
let perfil = null; // como está salvo no banco
let foto = '';

// ---------- Aparência e conversas: valem sem conta, só neste navegador ----------
function ligarOpcoes(nome, atual, definir) {
	document.querySelectorAll(`input[name="${nome}"]`).forEach(opcao => {
		opcao.checked = opcao.value === atual;
		opcao.addEventListener('change', () => definir(opcao.value));
	});
}
ligarOpcoes('tema', window.aparencia.temaSalvo(), window.aparencia.definirTema);
ligarOpcoes('texto', window.aparencia.textoSalvo(), window.aparencia.definirTexto);

$('privado-padrao').checked = localStorage.getItem('anonimus_privado') !== 'nao';
$('privado-padrao').addEventListener('change', e => {
	localStorage.setItem('anonimus_privado', e.target.checked ? 'sim' : 'nao');
	// A escolha feita nesta aba passaria por cima do novo padrão.
	const daAba = JSON.parse(sessionStorage.getItem('anonimus_my_data') || 'null');
	if (daAba) sessionStorage.setItem('anonimus_my_data', JSON.stringify({ ...daAba, privado: e.target.checked }));
});

// ---------- Conta ----------
let avisoTimer;
function avisar(texto) {
	$('aviso').textContent = texto;
	$('aviso').hidden = false;
	clearTimeout(avisoTimer);
	avisoTimer = setTimeout(() => { $('aviso').hidden = true; }, 3000);
}

// Roda uma ação com o botão travado e o erro escrito perto dele.
async function tentar(botao, erroEl, acao, espera = 'Aguarde…') {
	const rotulo = botao.innerHTML;
	erroEl.textContent = '';
	botao.disabled = true;
	botao.textContent = espera;
	try {
		await acao();
	} catch (erro) {
		console.error(erro);
		if (!/popup-closed|cancelled-popup/.test(erro.code)) erroEl.textContent = mensagemDeErro(erro);
	} finally {
		botao.disabled = false;
		botao.innerHTML = rotulo;
	}
}

const mostrarFoto = ligarFoto({
	botao: $('btn-foto'), remover: $('btn-remover-foto'), entrada: $('entrada-foto'), avatar: $('btn-avatar'),
	chave: null, // a foto do perfil é separada da foto usada no chat
	aoMudar: nova => { foto = nova; }
});

async function mostrarConta() {
	const conta = await contaAtual();
	if (!conta) await entrar(); // deixa o login anônimo pronto, para o Google só abrir a janela
	perfil = conta ? await meuPerfil() : null;
	const removido = !!perfil && !!perfil.bloqueado;

	$('carregando').hidden = true;
	$('visitante').hidden = !!conta;
	$('removido').hidden = !removido;
	$('perfil').hidden = !conta || removido;
	$('senha').hidden = !perfil || removido;
	$('sessao').hidden = !conta;
	if (!conta) return;

	const google = conta.providerData.find(p => p.providerId === 'google.com');
	$('sessao-email').textContent = google ? `Conectada ao Google como ${google.email}. Só você vê este e-mail.` : '';
	$('perfil-titulo').textContent = perfil ? 'Seu perfil' : 'Escolha seu @';
	$('arroba').value = perfil ? perfil.arroba : '';
	$('nome').value = perfil?.nome || '';
	$('bio').value = perfil?.bio || '';
	contarBio();
	foto = perfil?.foto || '';
	mostrarFoto(foto);
	$('ver-perfil').hidden = !perfil;
	if (perfil) $('ver-perfil').href = `perfil.html?u=${perfil.arroba}`;
	$('senha-texto').textContent = temSenha()
		? 'Você já pode entrar com @ e senha. Para trocar a senha, digite outra.'
		: 'Crie uma senha para entrar também sem abrir o Google.';
}

const embutido = /Instagram|FBAN|FBAV|TikTok|musical_ly|Line\//i.test(navigator.userAgent);
$('btn-google').addEventListener('click', () => {
	if (embutido) {
		$('erro-google').textContent = 'O Google não permite entrar por dentro deste aplicativo. Abra anonimus.space no Chrome ou no Safari.';
		return;
	}
	tentar($('btn-google'), $('erro-google'), async () => {
		await entrarComGoogle();
		await mostrarConta();
	});
});

$('form-entrar').addEventListener('submit', e => {
	e.preventDefault();
	tentar(e.submitter, $('erro-entrar'), async () => {
		await entrarComSenha($('entrar-arroba').value, $('entrar-senha').value);
		$('form-entrar').reset();
		await mostrarConta();
	});
});

// ---------- Perfil ----------
const AJUDA_ARROBA = 'De 3 a 20 letras sem acento, números ou _';
const FORA_DO_FORMATO = 'Use de 3 a 20 letras sem acento, números ou _, sem espaços.';
let conferir;
function marcarArroba(texto, erro) {
	$('arroba-ajuda').textContent = texto;
	$('arroba-ajuda').classList.toggle('erro', erro);
	if (erro) $('arroba').setAttribute('aria-invalid', 'true');
	else $('arroba').removeAttribute('aria-invalid');
}
$('arroba').addEventListener('blur', () => {
	const arroba = limparArroba($('arroba').value);
	if (arroba && !FORMATO_ARROBA.test(arroba)) marcarArroba(FORA_DO_FORMATO, true);
});
$('arroba').addEventListener('input', () => {
	clearTimeout(conferir);
	const arroba = limparArroba($('arroba').value);
	marcarArroba(AJUDA_ARROBA, false);
	if (!FORMATO_ARROBA.test(arroba) || arroba === perfil?.arroba) return;
	conferir = setTimeout(async () => {
		const livre = await arrobaLivre(arroba).catch(() => null);
		if (livre === null || limparArroba($('arroba').value) !== arroba) return;
		marcarArroba(livre ? `@${arroba} está livre.` : `@${arroba} já tem dono. Tente outro.`, !livre);
	}, 400);
});

function contarBio() {
	$('bio-conta').textContent = `${$('bio').value.length} de 160`;
}
$('bio').addEventListener('input', contarBio);

$('form-perfil').addEventListener('submit', e => {
	e.preventDefault();
	const arroba = limparArroba($('arroba').value);
	if (!FORMATO_ARROBA.test(arroba)) {
		$('arroba').focus();
		marcarArroba(FORA_DO_FORMATO, true);
		return;
	}
	tentar($('btn-salvar'), $('erro-perfil'), async () => {
		await salvarPerfil({ arroba, nome: $('nome').value.trim() || arroba, bio: $('bio').value.trim(), foto }, perfil);
		await mostrarConta();
		marcarArroba(AJUDA_ARROBA, false);
		avisar('Perfil salvo');
	}, 'Salvando…');
});

$('form-senha').addEventListener('submit', e => {
	e.preventDefault();
	tentar(e.submitter, $('erro-senha'), async () => {
		await definirSenha($('nova-senha').value, perfil.arroba);
		$('form-senha').reset();
		await mostrarConta();
		avisar('Senha salva');
	}, 'Salvando…');
});

document.querySelectorAll('[data-ver]').forEach(botao => botao.addEventListener('click', () => {
	const campo = $(botao.dataset.ver);
	const mostrar = campo.type === 'password';
	campo.type = mostrar ? 'text' : 'password';
	botao.textContent = mostrar ? 'Ocultar' : 'Mostrar';
	botao.setAttribute('aria-pressed', mostrar);
}));

// ---------- Sessão ----------
$('btn-sair').addEventListener('click', () => tentar($('btn-sair'), $('erro-sessao'), async () => {
	await sair();
	await mostrarConta();
}));
$('btn-apagar').addEventListener('click', () => {
	$('confirmar-apagar').returnValue = '';
	$('confirmar-apagar').showModal();
});
$('confirmar-apagar').addEventListener('close', () => {
	if ($('confirmar-apagar').returnValue !== 'sim') return;
	tentar($('btn-apagar'), $('erro-sessao'), async () => {
		await apagarConta();
		await mostrarConta();
		avisar('Conta apagada');
	});
});

mostrarConta().catch(erro => {
	console.error(erro);
	$('carregando').textContent = 'Não deu para carregar sua conta. Verifique sua internet e recarregue a página.';
});
ficarOnline();
