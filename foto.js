// foto.js - Foto de perfil: escolher e cortar uma imagem, ou abrir o editor de avatar.
export const CHAVE_FOTO = 'anonimus_profile_pic';

// chave: onde guardar neste navegador; com null, só avisa por aoMudar.
export function ligarFoto({ botao, remover, entrada, avatar, chave = CHAVE_FOTO, aoMudar = () => {} }) {
	const mostrar = dataUrl => {
		botao.style.backgroundImage = dataUrl ? `url(${dataUrl})` : '';
		botao.classList.toggle('has-image', !!dataUrl);
		botao.setAttribute('aria-label', dataUrl ? 'Trocar foto de perfil' : 'Escolher foto de perfil');
		remover.hidden = !dataUrl;
	};
	const mudar = dataUrl => {
		if (chave && dataUrl) localStorage.setItem(chave, dataUrl);
		else if (chave) localStorage.removeItem(chave);
		mostrar(dataUrl);
		aoMudar(dataUrl);
	};
	mostrar(chave && localStorage.getItem(chave));

	botao.addEventListener('click', () => entrada.click());
	remover.addEventListener('click', () => {
		mudar('');
		botao.focus();
	});
	entrada.addEventListener('change', () => {
		const arquivo = entrada.files[0];
		entrada.value = ''; // permite escolher o mesmo arquivo de novo
		if (arquivo) cortar(arquivo, mudar);
	});
	avatar.addEventListener('click', async () => {
		const { editarAvatar } = await import('./editor-avatar.js'); // só baixa quando for usar
		const imagem = await editarAvatar();
		if (imagem) mudar(imagem);
	});
	return mostrar;
}

const MODELO_CORTE = `
	<h2 id="crop-titulo">Ajuste sua foto</h2>
	<div class="corte"><img alt="Foto a ser cortada"></div>
	<div class="dialogo-acoes">
		<button type="button" class="botao botao-suave" id="btn-cancel-crop">Cancelar</button>
		<button type="button" class="botao" id="btn-confirm-crop">Salvar foto</button>
	</div>`;

function cortar(arquivo, pronto) {
	const dialogo = document.createElement('dialog');
	dialogo.className = 'dialogo';
	dialogo.setAttribute('aria-labelledby', 'crop-titulo');
	dialogo.innerHTML = MODELO_CORTE;
	document.body.append(dialogo);
	let cropper = null;

	const leitor = new FileReader();
	leitor.onload = () => {
		const imagem = dialogo.querySelector('img');
		imagem.src = leitor.result;
		dialogo.showModal(); // o Cropper precisa do diálogo visível para medir a área
		cropper = new Cropper(imagem, {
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

	dialogo.querySelector('#btn-cancel-crop').addEventListener('click', () => dialogo.close());
	dialogo.querySelector('#btn-confirm-crop').addEventListener('click', () => {
		const canvas = cropper && cropper.getCroppedCanvas({ width: 300, height: 300, fillColor: '#fff' });
		if (!canvas) return; // imagem ainda carregando
		pronto(canvas.toDataURL('image/jpeg', 0.8));
		dialogo.close();
	});
	// Cobre os botões e também a tecla Esc.
	dialogo.addEventListener('close', () => {
		if (cropper) cropper.destroy();
		dialogo.remove();
	});
}
