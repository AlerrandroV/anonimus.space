// config.js - Configurações: conta, senha e aparência. O perfil é editado na tela inicial.
import {
	contaAtual, entrarComGoogle, entrarComSenha, meuPerfil, definirSenha, temSenha, sair, apagarConta,
	mensagemDeErro
} from './conta.js';
import { entrar } from './firebase.js';
import { ficarOnline } from './presenca.js';

const $ = id => document.getElementById(id);
let perfil = null; // como está salvo no banco

// ---------- Aparência: vale sem conta, só neste navegador ----------
function ligarOpcoes(nome, atual, definir) {
	document.querySelectorAll(`input[name="${nome}"]`).forEach(opcao => {
		opcao.checked = opcao.value === atual;
		opcao.addEventListener('change', () => definir(opcao.value));
	});
}
ligarOpcoes('tema', window.aparencia.temaSalvo(), window.aparencia.definirTema);
ligarOpcoes('texto', window.aparencia.textoSalvo(), window.aparencia.definirTexto);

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

async function mostrarConta() {
	const conta = await contaAtual();
	if (!conta) await entrar(); // deixa o login anônimo pronto, para o Google só abrir a janela
	perfil = conta ? await meuPerfil() : null;
	const removido = !!perfil && !!perfil.bloqueado;

	$('carregando').hidden = true;
	$('visitante').hidden = !!conta;
	$('removido').hidden = !removido;
	$('senha').hidden = !perfil || removido;
	$('sessao').hidden = !conta;
	if (!conta) return;

	const google = conta.providerData.find(p => p.providerId === 'google.com');
	$('sessao-email').textContent = google ? `Conectada ao Google como ${google.email}. Só você vê este e-mail.` : '';
	$('ir-perfil').hidden = removido;
	$('ir-perfil').textContent = perfil ? 'Editar meu perfil' : 'Escolher meu @';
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

// ---------- Senha ----------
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
