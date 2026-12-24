// script.js - Tela inicial: perfil, foto e entrada no chat.
const $ = id => document.getElementById(id);
const CHAVE_FOTO = 'anonimus_profile_pic';

const form = $('match-form');
const aceite = $('terms-checkbox');
const erroTermos = $('terms-error');
const btnFoto = $('btn-profile-pic');
const btnRemoverFoto = $('btn-remove-pic');
const inputFoto = $('input-profile-pic');
const dialogoCorte = $('cropper-dialog');
const imagemCorte = $('image-to-crop');

// Ao voltar do chat, mantém o que a pessoa já tinha preenchido nesta aba.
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
	sessionStorage.setItem('anonimus_my_data', JSON.stringify({
		name: $('input-nickname').value.trim() || 'Anônimo',
		avatar: localStorage.getItem(CHAVE_FOTO) || '',
		gender: dados.get('genero'),
		interest: dados.get('interesse'),
		privado: $('hide-ip').checked
	}));
	window.location.href = 'chat.html';
});

aceite.addEventListener('change', () => {
	erroTermos.textContent = '';
	aceite.removeAttribute('aria-invalid');
});

// ---------- Foto de perfil ----------
function mostrarFoto(dataUrl) {
	btnFoto.style.backgroundImage = dataUrl ? `url(${dataUrl})` : '';
	btnFoto.classList.toggle('has-image', !!dataUrl);
	btnFoto.setAttribute('aria-label', dataUrl ? 'Trocar foto de perfil' : 'Escolher foto de perfil');
	btnRemoverFoto.hidden = !dataUrl;
}
mostrarFoto(localStorage.getItem(CHAVE_FOTO));

btnFoto.addEventListener('click', () => inputFoto.click());
btnRemoverFoto.addEventListener('click', () => {
	localStorage.removeItem(CHAVE_FOTO);
	mostrarFoto('');
	btnFoto.focus();
});

let cropper = null;

inputFoto.addEventListener('change', () => {
	const arquivo = inputFoto.files[0];
	inputFoto.value = ''; // permite escolher o mesmo arquivo de novo
	if (!arquivo) return;
	const leitor = new FileReader();
	leitor.onload = () => {
		imagemCorte.src = leitor.result;
		dialogoCorte.showModal(); // o Cropper precisa do diálogo visível para medir a área
		cropper = new Cropper(imagemCorte, {
			aspectRatio: 1,
			viewMode: 1,
			dragMode: 'move',
			autoCropArea: 1,
			restore: false,
			guides: false,
			center: false,
			highlight: false,
			cropBoxMovable: false,
			cropBoxResizable: false,
			toggleDragModeOnDblclick: false
		});
	};
	leitor.readAsDataURL(arquivo);
});

$('btn-cancel-crop').addEventListener('click', () => dialogoCorte.close());

$('btn-confirm-crop').addEventListener('click', () => {
	const canvas = cropper && cropper.getCroppedCanvas({ width: 300, height: 300 });
	if (!canvas) return; // imagem ainda carregando
	const foto = canvas.toDataURL('image/jpeg', 0.8);
	localStorage.setItem(CHAVE_FOTO, foto);
	mostrarFoto(foto);
	dialogoCorte.close();
});

// Cobre os botões e também a tecla Esc.
dialogoCorte.addEventListener('close', () => {
	if (cropper) cropper.destroy();
	cropper = null;
});
