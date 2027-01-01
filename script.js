// script.js - Tela inicial: perfil, foto e entrada no chat.
import { ligarFoto, CHAVE_FOTO } from './foto.js';

const $ = id => document.getElementById(id);

const form = $('match-form');
const aceite = $('terms-checkbox');
const erroTermos = $('terms-error');

// Ao voltar do chat, mantém o que a pessoa já tinha preenchido nesta aba.
$('hide-ip').checked = localStorage.getItem('anonimus_privado') !== 'nao'; // padrão escolhido nas configurações
const anterior = JSON.parse(sessionStorage.getItem('anonimus_my_data') || 'null');
if (anterior) {
	$('input-nickname').value = anterior.name;
	$('hide-ip').checked = anterior.privado !== false;
	for (const [campo, valor] of [['genero', anterior.gender], ['interesse', anterior.interest]]) {
		const opcao = form.querySelector(`input[name="${campo}"][value="${valor}"]`);
		if (opcao) opcao.checked = true;
	}
}

form.addEventListener('submit', e => {
	e.preventDefault();
	if (!aceite.checked) {
		erroTermos.textContent = 'Marque que concorda com os termos para continuar.';
		aceite.setAttribute('aria-invalid', 'true');
		aceite.focus();
		return;
	}

	const dados = new FormData(form);
	const perfil = {
		name: $('input-nickname').value.trim() || 'Anônimo',
		avatar: localStorage.getItem(CHAVE_FOTO) || '',
		gender: dados.get('genero'),
		interest: dados.get('interesse'),
		privado: $('hide-ip').checked
	};
	sessionStorage.setItem('anonimus_my_data', JSON.stringify(perfil));
	// Lembrado para conversar com contatos sem passar por aqui de novo.
	localStorage.setItem('anonimus_ultimo', JSON.stringify({ ...perfil, avatar: '' }));
	window.location.href = 'chat.html';
});

aceite.addEventListener('change', () => {
	erroTermos.textContent = '';
	aceite.removeAttribute('aria-invalid');
});

// ---------- Foto de perfil ----------
ligarFoto({ botao: $('btn-profile-pic'), remover: $('btn-remove-pic'), entrada: $('input-profile-pic'), avatar: $('btn-avatar') });
