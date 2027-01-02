// chat.js - Interface do chat. O pareamento e a conexão ficam em conexao.js.
import { procurar, encerrar, enviar, conectado, bloquear, parceiro, comFirebase, prepararDenuncia } from "./conexao.js";
import { pedirContato, aceitarContato, recusarContato, ehContato, temConta, ouvirOnline } from "./contatos.js";
import { mostrarAgenda, ligarConvite, perguntaDaNoite } from "./agenda.js";
import { ref, onValue } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { db, entrar } from "./firebase.js";
import { ficarOnline } from "./presenca.js";
import { lerPerfilLocal } from "./perfil-local.js";
import { mandar, mandarDeNovo, cabe, envioEmAndamento, esperarEnvios, aoMudarConversas, avisarMudanca } from "./mensageiro.js";
import { lerConversa, lerMensagem, marcarLidas, apagarConversa, guardarPessoa, lerPessoas } from "./historico.js";

// chat.html#amigo=<uid>: conversa guardada com um amigo, em vez de alguém da fila.
const amigo = new URLSearchParams(location.hash.slice(1)).get('amigo');
const myDataStr = amigo ? JSON.stringify(lerPerfilLocal()) : sessionStorage.getItem('anonimus_my_data');
if (!myDataStr) window.location.href = 'index.html';
const myData = JSON.parse(myDataStr);

const eventosDaConexao = {
	aoProcurar: () => setSearchingUI(),
	aoConectar: (perfil, modo) => {
		console.log(`Conectado (${modo === 'p2p' ? 'direto, P2P' : 'relay cifrado'})`);
		setPartnerUI(perfil);
	},
	aoReceber: handleIncomingData,
	aoDesconectar: () => setEndedUI('Desconectado', 'A outra pessoa saiu da conversa.'),
	aoFalhar: (erro) => {
		console.error('Falha ao conectar:', erro);
		if (erro.codigo === 'suspenso') {
			setEndedUI('Acesso suspenso', 'Você recebeu denúncias e não pode conversar no momento.');
			return;
		}
		if (erro.codigo === 'outra-aba') {
			setEndedUI('Chat já aberto', 'O chat está aberto em outra aba deste navegador. Feche a outra aba e tente de novo.');
			return;
		}
		setEndedUI('Sem conexão', 'Não foi possível conectar. Verifique sua internet e tente de novo.');
	}
};

const podeEnviar = () => amigo ? amigoOnline : conectado();

// Troca o desenho de um botão pelo símbolo de mesmo nome em icones.svg.
function setIcon(el, name) {
	el.querySelector('use').setAttribute('href', `icones.svg#${name}`);
}

function createIconButton(name, label) {
	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'botao-icone';
	btn.setAttribute('aria-label', label);
	btn.innerHTML = `<svg class="icone" aria-hidden="true"><use href="icones.svg#${name}"/></svg>`;
	return btn;
}

let avisoTimer = null;
function avisar(texto) {
	const el = document.getElementById('aviso');
	el.hidden = false;
	el.textContent = texto;
	clearTimeout(avisoTimer);
	avisoTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ==========================================
// 4.1 PROTOCOLO DE MENSAGENS (texto + áudio + imagem em chunks)
// ==========================================
const incomingAudioBuffers = {};
const incomingImageBuffers = {};
const MAX_CHUNKS = 1000; // ~16 MB: impede o parceiro de esgotar a memória da aba

const validChunkCount = n => Number.isInteger(n) && n > 0 && n <= MAX_CHUNKS;
const validChunk = (buf, p) => Number.isInteger(p.index) && p.index >= 0 && p.index < buf.chunks.length && typeof p.data === 'string';

function handleIncomingData(raw) {
	let payload;
	try {
		payload = JSON.parse(raw);
	} catch (err) {
		return; // mensagem em formato inesperado
	}
	if (!payload || typeof payload !== 'object') return;

	switch (payload.type) {
		case 'contato-pedido':
			chegouPedido();
			break;

		case 'contato-aceito':
			// Confere no banco: a mensagem sozinha não prova nada.
			if (contato.estado === 'pedi') {
				const este = contato;
				comFirebase(() => ehContato(este.uid)).then(sim => { if (sim && contato === este && este.estado !== 'sim') viramosContatos(); }).catch(() => {});
			}
			break;

		case 'text':
			if (typeof payload.text === 'string') printMessage(payload.text, 'received');
			break;

		case 'audio-start':
			if (!validChunkCount(payload.totalChunks)) return;
			incomingAudioBuffers[payload.id] = {
				chunks: new Array(payload.totalChunks),
				duration: payload.duration,
				peaks: Array.isArray(payload.peaks) ? payload.peaks.slice(0, WAVE_BAR_COUNT) : [],
				mimeType: payload.mimeType || 'audio/webm'
			};
			break;

		case 'audio-chunk': {
			const buf = incomingAudioBuffers[payload.id];
			if (!buf || !validChunk(buf, payload)) return;
			buf.chunks[payload.index] = payload.data;
			break;
		}

		case 'audio-end': {
			const buf = incomingAudioBuffers[payload.id];
			if (!buf) return;
			const base64 = buf.chunks.join('');
			const blob = base64ToBlob(base64, buf.mimeType);
			const url = URL.createObjectURL(blob);
			printAudioMessage({ url, duration: buf.duration, peaks: buf.peaks }, 'received');
			delete incomingAudioBuffers[payload.id];
			break;
		}

		case 'image-start':
			if (!validChunkCount(payload.totalChunks)) return;
			incomingImageBuffers[payload.id] = {
				chunks: new Array(payload.totalChunks),
				caption: payload.caption || '',
				mimeType: payload.mimeType || 'image/jpeg'
			};
			break;

		case 'image-chunk': {
			const buf = incomingImageBuffers[payload.id];
			if (!buf || !validChunk(buf, payload)) return;
			buf.chunks[payload.index] = payload.data;
			break;
		}

		case 'image-end': {
			const buf = incomingImageBuffers[payload.id];
			if (!buf) return;
			const base64 = buf.chunks.join('');
			const dataUrl = `data:${buf.mimeType};base64,${base64}`;
			printImageMessage(dataUrl, buf.caption, 'received');
			delete incomingImageBuffers[payload.id];
			break;
		}
	}
}

function base64ToBlob(base64, mimeType) {
	const byteChars = atob(base64);
	const byteNumbers = new Array(byteChars.length);
	for (let i = 0; i < byteChars.length; i++) {
		byteNumbers[i] = byteChars.charCodeAt(i);
	}
	return new Blob([new Uint8Array(byteNumbers)], { type: mimeType });
}

function blobToBase64(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onloadend = () => resolve(reader.result.split(',')[1]);
		reader.onerror = reject;
		reader.readAsDataURL(blob);
	});
}

const CHUNK_SIZE = 16000; // caracteres de base64 por pacote enviado (áudio e imagem)

async function sendAudioOverDataChannel(blob, duration, peaks) {
	if (!conectado()) return;

	const base64 = await blobToBase64(blob);
	const id = `audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
	const totalChunks = Math.ceil(base64.length / CHUNK_SIZE);

	enviar(JSON.stringify({
		type: 'audio-start',
		id,
		duration,
		peaks,
		mimeType: blob.type,
		totalChunks
	}));

	for (let i = 0; i < totalChunks; i++) {
		const chunk = base64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
		enviar(JSON.stringify({ type: 'audio-chunk', id, index: i, data: chunk }));
	}

	enviar(JSON.stringify({ type: 'audio-end', id }));
}

function sendImageOverDataChannel(dataUrl, caption, mimeType) {
	if (!conectado()) return;

	const base64 = dataUrl.split(',')[1];
	const id = `image_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
	const totalChunks = Math.ceil(base64.length / CHUNK_SIZE);

	enviar(JSON.stringify({
		type: 'image-start',
		id,
		caption: caption || '',
		mimeType,
		totalChunks
	}));

	for (let i = 0; i < totalChunks; i++) {
		const chunk = base64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
		enviar(JSON.stringify({ type: 'image-chunk', id, index: i, data: chunk }));
	}

	enviar(JSON.stringify({ type: 'image-end', id }));
}

const chatInput = document.getElementById('chatInputMessage');
const btnActionChat = document.getElementById('btnActionChat');
const MAX_LINES = 5;

function autoResizeTextarea() {
	chatInput.style.height = 'auto';
	const lineHeight = parseFloat(getComputedStyle(chatInput).lineHeight);
	const maxHeight = lineHeight * MAX_LINES;
	const style = getComputedStyle(chatInput);
	const extra = chatInput.offsetHeight - chatInput.clientHeight; // bordas
	const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
	const newHeight = Math.min(chatInput.scrollHeight, maxHeight + padding) + extra;

	chatInput.style.height = `${newHeight}px`;
	chatInput.style.overflowY = chatInput.scrollHeight > maxHeight + padding ? 'auto' : 'hidden';
}

function updateActionIcon() {
	const hasContent = chatInput.value.trim() !== '' || pendingImages.length > 0;
	setIcon(btnActionChat, hasContent ? 'send-horizontal' : 'mic');
	btnActionChat.setAttribute('aria-label', hasContent ? 'Enviar mensagem' : 'Gravar áudio');
}

chatInput.addEventListener('input', () => {
	autoResizeTextarea();
	updateActionIcon();
});

// Com teclado físico, Enter envia e Shift+Enter quebra a linha. No celular, Enter quebra a linha.
chatInput.addEventListener('keydown', (e) => {
	if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !matchMedia('(pointer: fine)').matches) return;
	e.preventDefault();
	if (chatInput.value.trim() !== '' || pendingImages.length > 0) btnActionChat.click();
});

btnActionChat.addEventListener('click', () => {
	if (recordingState !== 'idle') return;

	if (pendingImages.length > 0) {
		sendPendingImages();
		return;
	}

	const msg = chatInput.value.trim();
	if (!msg) {
		startRecording();
		return;
	}

	const foi = amigo ? mandarAoAmigo({ type: 'text', text: msg }) : enviar(JSON.stringify({ type: 'text', text: msg }));
	if (foi) {
		if (!amigo) printMessage(msg, 'sent');
		chatInput.value = '';
		autoResizeTextarea();
		updateActionIcon();
	}
});

// ==========================================
// 4.15 ENVIO DE IMAGENS
// ==========================================
const MAX_PENDING_IMAGES = 5;
const IMAGE_MAX_DIMENSION = 1280;
const IMAGE_JPEG_QUALITY = 0.82;

let pendingImages = []; // [{ id, dataUrl }]

const imagePreviewTray = document.getElementById('imagePreviewTray');
const inputImagePicker = document.getElementById('inputImagePicker');

document.getElementById('btnSendImage').addEventListener('click', () => {
	inputImagePicker.click();
});

inputImagePicker.addEventListener('change', (e) => {
	handleSelectedFiles(e.target.files);
	e.target.value = ''; // permite selecionar o mesmo arquivo de novo depois
});

// --- Drag & drop (ex: arrastar arquivos do Explorer no Windows) ---
const chatScreenEl = document.getElementById('chatScreen');

['dragenter', 'dragover'].forEach(evt => {
	chatScreenEl.addEventListener(evt, (e) => {
		if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
		e.preventDefault();
		chatScreenEl.classList.add('drag-over');
	});
});

['dragleave', 'drop'].forEach(evt => {
	chatScreenEl.addEventListener(evt, (e) => {
		e.preventDefault();
		chatScreenEl.classList.remove('drag-over');
	});
});

chatScreenEl.addEventListener('drop', (e) => {
	if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
		handleSelectedFiles(e.dataTransfer.files);
	}
});

async function handleSelectedFiles(fileList) {
	const files = Array.from(fileList).filter(f => f.type.startsWith('image/'));
	const availableSlots = MAX_PENDING_IMAGES - pendingImages.length;
	if (files.length > availableSlots) avisar(`Dá para enviar até ${MAX_PENDING_IMAGES} imagens por vez.`);
	if (availableSlots <= 0) return;

	const filesToAdd = files.slice(0, availableSlots);

	for (const file of filesToAdd) {
		try {
			const dataUrl = await resizeImageFile(file, IMAGE_MAX_DIMENSION, IMAGE_JPEG_QUALITY);
			pendingImages.push({
				id: `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
				dataUrl
			});
		} catch (err) {
			console.error('Erro ao processar imagem:', err);
		}
	}

	renderImagePreviewTray();
	updateActionIcon();
}

function resizeImageFile(file, maxDimension, quality) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = (e) => {
			const img = new Image();
			img.onload = () => {
				let { width, height } = img;
				if (width > maxDimension || height > maxDimension) {
					if (width > height) {
						height = Math.round(height * (maxDimension / width));
						width = maxDimension;
					} else {
						width = Math.round(width * (maxDimension / height));
						height = maxDimension;
					}
				}
				const canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				canvas.getContext('2d').drawImage(img, 0, 0, width, height);
				resolve(canvas.toDataURL('image/jpeg', quality));
			};
			img.onerror = reject;
			img.src = e.target.result;
		};
		reader.onerror = reject;
		reader.readAsDataURL(file);
	});
}

function renderImagePreviewTray() {
	imagePreviewTray.innerHTML = '';

	if (pendingImages.length === 0) {
		imagePreviewTray.style.display = 'none';
		return;
	}

	imagePreviewTray.style.display = 'flex';

	pendingImages.forEach(item => {
		const card = document.createElement('div');
		card.className = 'image-preview-card';

		const img = document.createElement('img');
		img.src = item.dataUrl;
		img.alt = 'Imagem a enviar';
		card.appendChild(img);

		const removeBtn = createIconButton('x', 'Remover imagem');
		removeBtn.className = 'image-preview-remove';
		removeBtn.addEventListener('click', () => {
			pendingImages = pendingImages.filter(i => i.id !== item.id);
			renderImagePreviewTray();
			updateActionIcon();
		});
		card.appendChild(removeBtn);

		imagePreviewTray.appendChild(card);
	});
}

function sendPendingImages() {
	if (!podeEnviar()) return; // mantém as imagens até ter alguém do outro lado
	const caption = chatInput.value.trim();
	const imagesToSend = pendingImages;

	pendingImages = [];
	chatInput.value = '';
	autoResizeTextarea();
	renderImagePreviewTray();
	updateActionIcon();

	imagesToSend.forEach((item, index) => {
		// O comentário pertence só à última imagem do lote
		const itemCaption = index === imagesToSend.length - 1 ? caption : '';
		if (amigo) {
			mandarAoAmigo({ type: 'image', data: item.dataUrl.split(',')[1], caption: itemCaption });
			return;
		}
		printImageMessage(item.dataUrl, itemCaption, 'sent');
		sendImageOverDataChannel(item.dataUrl, itemCaption, 'image/jpeg');
	});
}

// ==========================================
// 4.2 GRAVAÇÃO DE ÁUDIO
// ==========================================
const normalFooterControls = document.getElementById('normalFooterControls');
const recordingFooterControls = document.getElementById('recordingFooterControls');
const recordingRow1 = document.querySelector('.recording-row1');
const recTimerEl = document.getElementById('recTimer');
const recWaveformEl = document.getElementById('recWaveform');
const btnRecPlayPause = document.getElementById('btnRecPlayPause');
const btnRecCancel = document.getElementById('btnRecCancel');
const btnRecToggle = document.getElementById('btnRecToggle');
const btnRecSend = document.getElementById('btnRecSend');

const MAX_RECORDING_MS = 20000;
const WAVE_BAR_COUNT = 28; // usado só na waveform da bolha de mensagem já enviada
const REC_WAVE_BAR_WIDTH = 3; // precisa bater com .wave-bar { width: 3px } no CSS
const REC_WAVE_BAR_GAP = 2;   // precisa bater com o gap de .rec-waveform no CSS

let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];
let recordingState = 'idle'; // 'idle' | 'recording' | 'paused'
let recordingElapsedMs = 0;
let recordingSegmentStart = 0;
let recordingTimerInterval = null;
let audioCtx = null;
let analyserNode = null;
let waveformRAF = null;
let previewAudioEl = null;
let totalWaveBars = 0;
let waveBarsAdded = 0;
let peakSinceLastBar = 0;

let requestingMic = false;

async function startRecording() {
	if (requestingMic || !podeEnviar()) return;
	if (!navigator.mediaDevices || !window.MediaRecorder) {
		avisar('Este navegador não grava áudio.');
		return;
	}
	requestingMic = true;
	try {
		mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
	} catch (err) {
		console.error('Não foi possível acessar o microfone:', err);
		avisar('Não foi possível acessar o microfone. Verifique as permissões.');
		return;
	} finally {
		requestingMic = false;
	}

	// A conversa pode ter acabado enquanto o navegador pedia permissão.
	if (!podeEnviar()) {
		stopMediaStream();
		return;
	}

	audioChunks = [];
	recordingElapsedMs = 0;
	recordingSegmentStart = performance.now();
	recordingState = 'recording';

	mediaRecorder = new MediaRecorder(mediaStream);
	mediaRecorder.ondataavailable = (e) => {
		if (e.data && e.data.size > 0) audioChunks.push(e.data);
	};
	// Timeslice de 250ms: garante que audioChunks vá sendo preenchido
	// continuamente (não só no .stop()), permitindo o preview durante a pausa.
	mediaRecorder.start(250);

	showRecordingUI(); // precisa ficar visível ANTES de medir a largura da faixa
	initWaveformTrack();
	setupWaveformAnalyser(mediaStream);
	startRecordingTimer();
}

function startRecordingTimer() {
	clearInterval(recordingTimerInterval);
	recordingTimerInterval = setInterval(() => {
		if (recordingState !== 'recording') return; // não mexe no visor durante pausa/prévia

		const now = performance.now();
		recordingElapsedMs += now - recordingSegmentStart;
		recordingSegmentStart = now;

		if (recordingElapsedMs >= MAX_RECORDING_MS) {
			recordingElapsedMs = MAX_RECORDING_MS;
			pauseRecording(); // atinge o limite de 20s: pausa pronta pra enviar
		}

		updateWaveformBars();
		updateRecTimerDisplay();
	}, 100);
}

function updateRecTimerDisplay() {
	recTimerEl.textContent = `${Math.floor(recordingElapsedMs / 1000)}"`;
}

function pauseRecording() {
	if (recordingState !== 'recording') return;
	// Força o flush do que já foi gravado até agora, senão o preview fica vazio.
	if (mediaRecorder.state === 'recording') mediaRecorder.requestData();
	mediaRecorder.pause();
	recordingState = 'paused';
	stopWaveformAnalyser();
	updateRecTimerDisplay(); // fixa o visor no tempo gravado (o setInterval para de mexer nele agora)
	updateRecordingUIState();
}

function resumeRecording() {
	if (recordingState !== 'paused') return;
	if (recordingElapsedMs >= MAX_RECORDING_MS) return; // já no limite de 20s
	discardPreviewAudio();
	mediaRecorder.resume();
	recordingState = 'recording';
	recordingSegmentStart = performance.now();
	setupWaveformAnalyser(mediaStream);
	updateRecordingUIState();
}

btnRecToggle.addEventListener('click', () => {
	if (recordingState === 'recording') pauseRecording();
	else if (recordingState === 'paused') resumeRecording();
});

function updateRecordingUIState() {
	const isPaused = recordingState === 'paused';
	recordingRow1.classList.toggle('state-paused', isPaused);
	btnRecPlayPause.style.display = isPaused ? 'grid' : 'none';
	btnRecToggle.textContent = isPaused ? 'Continuar gravação' : 'Pausar gravação';
	if (isPaused) setPreviewIcon('play');
}

// --- Preview do que já foi gravado (só disponível pausado) ---
let previewAudioUrl = null;

btnRecPlayPause.addEventListener('click', () => {
	if (recordingState !== 'paused') return;

	if (previewAudioEl) {
		if (previewAudioEl.paused) {
			previewAudioEl.play();
			setPreviewIcon('pause');
		} else {
			previewAudioEl.pause();
			setPreviewIcon('play');
		}
		return;
	}

	const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
	previewAudioUrl = URL.createObjectURL(blob);
	previewAudioEl = new Audio(previewAudioUrl);

	previewAudioEl.addEventListener('timeupdate', updatePreviewProgress);
	previewAudioEl.addEventListener('ended', () => {
		setPreviewIcon('play');
		resetPreviewProgress();
	});

	previewAudioEl.play();
	setPreviewIcon('pause');
});

function updatePreviewProgress() {
	if (!previewAudioEl) return;

	// Usa o tempo que NÓS cronometramos, não audioEl.duration — blobs do
	// MediaRecorder retornam duration = Infinity em vários navegadores.
	const durationSec = recordingElapsedMs / 1000;
	if (durationSec <= 0) return;

	// Mesma lógica de "tocado/não tocado" usada na bolha de mensagem de áudio
	const bars = recWaveformEl.querySelectorAll('.wave-bar');
	if (bars.length) {
		const progress = Math.min(1, previewAudioEl.currentTime / durationSec);
		const playedCount = Math.floor(progress * bars.length);
		bars.forEach((bar, i) => bar.classList.toggle('played', i < playedCount));
	}

	const remaining = Math.max(0, Math.ceil(durationSec - previewAudioEl.currentTime));
	recTimerEl.textContent = `${remaining}"`;
}

function resetPreviewProgress() {
	recWaveformEl.querySelectorAll('.wave-bar').forEach(bar => bar.classList.remove('played'));
	updateRecTimerDisplay(); // volta a mostrar o tempo gravado (não mais o de reprodução)
}

function discardPreviewAudio() {
	if (previewAudioEl) {
		previewAudioEl.pause();
		previewAudioEl.removeEventListener('timeupdate', updatePreviewProgress);
	}
	if (previewAudioUrl) {
		URL.revokeObjectURL(previewAudioUrl);
		previewAudioUrl = null;
	}
	previewAudioEl = null;
	resetPreviewProgress();
}

function setPreviewIcon(name) {
	setIcon(btnRecPlayPause, name);
	btnRecPlayPause.setAttribute('aria-label', name === 'pause' ? 'Pausar gravação' : 'Ouvir gravação');
}

// --- Cancelar ---
btnRecCancel.addEventListener('click', cancelRecording);

function cancelRecording() {
	if (mediaRecorder && mediaRecorder.state !== 'inactive') {
		mediaRecorder.onstop = null;
		mediaRecorder.stop();
	}
	if (previewAudioEl) { discardPreviewAudio(); }
	stopMediaStream();
	stopWaveformAnalyser();
	clearInterval(recordingTimerInterval);
	audioChunks = [];
	recordingState = 'idle';
	hideRecordingUI();
}

function stopMediaStream() {
	if (mediaStream) {
		mediaStream.getTracks().forEach(track => track.stop());
		mediaStream = null;
	}
}

// --- Enviar ---
btnRecSend.addEventListener('click', finishAndSendRecording);

function finishAndSendRecording() {
	if (!mediaRecorder || !podeEnviar()) return;
	if (previewAudioEl) { discardPreviewAudio(); }

	const durationSeconds = Math.max(1, Math.round(recordingElapsedMs / 1000));

	if (mediaRecorder.state === 'inactive') {
		sendRecordedAudio(durationSeconds);
	} else {
		mediaRecorder.onstop = () => sendRecordedAudio(durationSeconds);
		mediaRecorder.stop();
	}
}

async function sendRecordedAudio(durationSeconds) {
	stopWaveformAnalyser();
	clearInterval(recordingTimerInterval);
	stopMediaStream();

	const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
	audioChunks = [];
	recordingState = 'idle';
	hideRecordingUI();

	const peaks = await computeWaveformPeaks(blob, WAVE_BAR_COUNT);
	if (amigo) {
		mandarAoAmigo({ type: 'audio', data: await blobToBase64(blob), mime: blob.type, duration: durationSeconds, peaks });
		return;
	}
	const localUrl = URL.createObjectURL(blob);

	printAudioMessage({ url: localUrl, duration: durationSeconds, peaks }, 'sent');
	sendAudioOverDataChannel(blob, durationSeconds, peaks);
}

// --- Troca de UI do footer ---
function showRecordingUI() {
	normalFooterControls.style.display = 'none';
	recordingFooterControls.style.display = 'flex';
	updateRecordingUIState();
	updateRecTimerDisplay();
}

function hideRecordingUI() {
	recordingFooterControls.style.display = 'none';
	normalFooterControls.style.display = 'flex';
	recordingRow1.classList.remove('state-paused');
	resetWaveformTrack();
}

// --- Waveform (faixa que cresce de 0 até a largura máxima, em 20s) ---
function initWaveformTrack() {
	recWaveformEl.innerHTML = '';
	const availableWidth = recWaveformEl.clientWidth; // maior largura possível, já respeitando o gap pros outros elementos
	const slot = REC_WAVE_BAR_WIDTH + REC_WAVE_BAR_GAP;
	totalWaveBars = Math.max(1, Math.floor(availableWidth / slot));
	waveBarsAdded = 0;
	peakSinceLastBar = 0;
}

function updateWaveformBars() {
	if (totalWaveBars === 0) return;
	const barIntervalMs = MAX_RECORDING_MS / totalWaveBars;
	const shouldHave = Math.min(totalWaveBars, Math.floor(recordingElapsedMs / barIntervalMs));

	while (waveBarsAdded < shouldHave) {
		appendWaveBar(peakSinceLastBar);
		peakSinceLastBar = 0;
		waveBarsAdded++;
	}
}

function appendWaveBar(level) {
	const bar = document.createElement('div');
	bar.className = 'wave-bar';
	const minH = 4, maxH = 26;
	bar.style.height = `${minH + Math.min(1, level) * (maxH - minH)}px`;
	recWaveformEl.appendChild(bar);
}

function resetWaveformTrack() {
	recWaveformEl.innerHTML = '';
	totalWaveBars = 0;
	waveBarsAdded = 0;
	peakSinceLastBar = 0;
}

function setupWaveformAnalyser(stream) {
	if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
	const source = audioCtx.createMediaStreamSource(stream);
	analyserNode = audioCtx.createAnalyser();
	analyserNode.fftSize = 256;
	source.connect(analyserNode);

	const dataArray = new Uint8Array(analyserNode.frequencyBinCount);

	function tick() {
		analyserNode.getByteTimeDomainData(dataArray);
		let sum = 0;
		for (let i = 0; i < dataArray.length; i++) {
			const v = (dataArray[i] - 128) / 128;
			sum += v * v;
		}
		const rms = Math.sqrt(sum / dataArray.length);
		peakSinceLastBar = Math.max(peakSinceLastBar, Math.min(1, rms * 4));
		waveformRAF = requestAnimationFrame(tick);
	}
	tick();
}

function stopWaveformAnalyser() {
	if (waveformRAF) cancelAnimationFrame(waveformRAF);
	waveformRAF = null;
}

async function computeWaveformPeaks(blob, barCount) {
	try {
		const arrayBuffer = await blob.arrayBuffer();
		if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
		const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
		const channelData = audioBuffer.getChannelData(0);
		const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
		const peaks = [];

		for (let i = 0; i < barCount; i++) {
			let max = 0;
			const start = i * blockSize;
			for (let j = 0; j < blockSize; j++) {
				const v = Math.abs(channelData[start + j] || 0);
				if (v > max) max = v;
			}
			peaks.push(max);
		}

		const globalMax = Math.max(...peaks, 0.05);
		return peaks.map(p => p / globalMax);
	} catch (err) {
		console.error('Erro ao gerar waveform:', err);
		return new Array(barCount).fill(0.4);
	}
}

// --- Renderização da bolha de mensagem de áudio ---
function printAudioMessage({ url, duration, peaks }, type) {
	registrar(type, '[áudio]', () => lerUrl(url));
	const bubble = document.createElement('div');
	bubble.className = `message-bubble audio-bubble ${type}`;

	const audioEl = new Audio(url);

	const playBtn = createIconButton('play', 'Ouvir áudio');
	const setPlaying = (playing) => {
		setIcon(playBtn, playing ? 'pause' : 'play');
		playBtn.setAttribute('aria-label', playing ? 'Pausar áudio' : 'Ouvir áudio');
	};

	const timer = document.createElement('span');
	timer.className = 'audio-timer';
	timer.textContent = `${duration}"`;

	const waveform = document.createElement('div');
	waveform.className = 'audio-waveform';
	peaks.forEach(p => {
		const bar = document.createElement('div');
		bar.className = 'wave-bar unplayed';
		bar.style.height = `${4 + p * 22}px`;
		waveform.appendChild(bar);
	});

	const restartBtn = createIconButton('rotate-ccw', 'Ouvir do início');

	bubble.append(playBtn, timer, waveform, restartBtn);
	addBubble(bubble);

	playBtn.addEventListener('click', () => {
		if (audioEl.paused) audioEl.play();
		else audioEl.pause();
	});

	restartBtn.addEventListener('click', () => {
		audioEl.currentTime = 0;
		audioEl.play();
	});

	audioEl.addEventListener('play', () => {
		setPlaying(true);
	});

	audioEl.addEventListener('pause', () => {
		setPlaying(false);
	});

	audioEl.addEventListener('ended', () => {
		setPlaying(false);
		timer.textContent = `${duration}"`;
		waveform.querySelectorAll('.wave-bar').forEach(bar => bar.classList.remove('played'));
	});

	audioEl.addEventListener('timeupdate', () => {
		// Usa a 'duration' que veio com a mensagem, não audioEl.duration
		// (blobs do MediaRecorder retornam Infinity em vários navegadores).
		if (!duration) return;
		const remaining = Math.max(0, Math.ceil(duration - audioEl.currentTime));
		timer.textContent = `${remaining}"`;

		const progress = Math.min(1, audioEl.currentTime / duration);
		const bars = waveform.querySelectorAll('.wave-bar');
		const playedCount = Math.floor(progress * bars.length);
		bars.forEach((bar, i) => bar.classList.toggle('played', i < playedCount));
	});
	return bubble;
}

// --- Renderização da bolha de mensagem de imagem ---
function printImageMessage(dataUrl, caption, type) {
	registrar(type, `[foto] ${caption}`.trim(), () => lerUrl(dataUrl));
	const bubble = document.createElement('div');
	bubble.className = `message-bubble image-bubble ${type}`;

	const photoWrap = document.createElement('button');
	photoWrap.type = 'button';
	photoWrap.setAttribute('aria-label', 'Ampliar imagem');
	photoWrap.className = 'image-bubble-photo';

	const img = document.createElement('img');
	img.src = dataUrl;
	img.loading = 'lazy';
	img.alt = type === 'sent' ? 'Imagem enviada' : 'Imagem recebida';
	photoWrap.appendChild(img);

	photoWrap.addEventListener('click', () => openImageLightbox(dataUrl));
	bubble.appendChild(photoWrap);

	if (caption) {
		const captionEl = document.createElement('p');
		captionEl.className = 'image-bubble-caption';
		captionEl.innerHTML = parseSimpleMarkdown(caption);
		bubble.appendChild(captionEl);
	}

	addBubble(bubble);
	return bubble;
}

// ==========================================
// 4.3 LIGHTBOX DE IMAGEM (POP-UP EM TELA CHEIA)
// ==========================================
const imageLightboxEl = document.getElementById('imageLightbox');
const lightboxImageEl = document.getElementById('lightboxImage');
const lightboxImageAreaEl = document.getElementById('lightboxImageArea');

const LIGHTBOX_MIN_ZOOM = 1;
const LIGHTBOX_MAX_ZOOM = 4;
const LIGHTBOX_ZOOM_STEP = 0.5;

let currentLightboxDataUrl = null;
let lightboxZoom = 1;
let lightboxPanX = 0;
let lightboxPanY = 0;
let isDraggingLightbox = false;
let lightboxDragStartX = 0;
let lightboxDragStartY = 0;
let lightboxPanStartX = 0;
let lightboxPanStartY = 0;

function openImageLightbox(dataUrl) {
	currentLightboxDataUrl = dataUrl;
	lightboxImageEl.src = dataUrl;
	lightboxZoom = 1;
	lightboxPanX = 0;
	lightboxPanY = 0;
	applyLightboxTransform();
	imageLightboxEl.showModal();
}

// O evento 'close' cobre o botão e também a tecla Esc.
imageLightboxEl.addEventListener('close', () => {
	lightboxImageEl.removeAttribute('src');
	currentLightboxDataUrl = null;
});

function setLightboxZoom(zoom) {
	lightboxZoom = Math.min(LIGHTBOX_MAX_ZOOM, Math.max(LIGHTBOX_MIN_ZOOM, zoom));
	if (lightboxZoom === LIGHTBOX_MIN_ZOOM) {
		lightboxPanX = 0;
		lightboxPanY = 0;
	}
	applyLightboxTransform();
}

function applyLightboxTransform() {
	lightboxImageEl.style.transform = `translate(${lightboxPanX}px, ${lightboxPanY}px) scale(${lightboxZoom})`;
}

document.getElementById('btnLightboxClose').addEventListener('click', () => imageLightboxEl.close());
document.getElementById('btnLightboxZoomIn').addEventListener('click', () => setLightboxZoom(lightboxZoom + LIGHTBOX_ZOOM_STEP));
document.getElementById('btnLightboxZoomOut').addEventListener('click', () => setLightboxZoom(lightboxZoom - LIGHTBOX_ZOOM_STEP));

// --- Arrastar pra mover a imagem (zoom só pelos botões, sem gesto de pinça) ---
lightboxImageAreaEl.addEventListener('pointerdown', (e) => {
	isDraggingLightbox = true;
	lightboxDragStartX = e.clientX;
	lightboxDragStartY = e.clientY;
	lightboxPanStartX = lightboxPanX;
	lightboxPanStartY = lightboxPanY;
	lightboxImageAreaEl.setPointerCapture(e.pointerId);
});

lightboxImageAreaEl.addEventListener('pointermove', (e) => {
	if (!isDraggingLightbox) return;
	lightboxPanX = lightboxPanStartX + (e.clientX - lightboxDragStartX);
	lightboxPanY = lightboxPanStartY + (e.clientY - lightboxDragStartY);
	applyLightboxTransform();
});

['pointerup', 'pointercancel'].forEach(evt => {
	lightboxImageAreaEl.addEventListener(evt, () => { isDraggingLightbox = false; });
});

// --- Compartilhar ---
document.getElementById('btnLightboxShare').addEventListener('click', async () => {
	if (!currentLightboxDataUrl) return;
	try {
		const blob = await (await fetch(currentLightboxDataUrl)).blob();
		const file = new File([blob], 'anonimus-imagem.jpg', { type: blob.type });

		if (navigator.canShare && navigator.canShare({ files: [file] })) {
			await navigator.share({ files: [file] });
		} else if (navigator.share) {
			await navigator.share({ url: currentLightboxDataUrl });
		} else {
			imageLightboxEl.close();
			avisar('Este navegador não compartilha imagens. Use o botão de baixar.');
		}
	} catch (err) {
		if (err.name !== 'AbortError') console.error('Erro ao compartilhar imagem:', err);
	}
});

// --- Copiar ---
document.getElementById('btnLightboxCopy').addEventListener('click', async () => {
	if (!currentLightboxDataUrl) return;
	try {
		const pngBlob = await dataUrlToPngBlob(currentLightboxDataUrl);
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
		imageLightboxEl.close();
		avisar('Imagem copiada.');
	} catch (err) {
		console.error('Erro ao copiar imagem:', err);
		imageLightboxEl.close();
		avisar('Não foi possível copiar. Use o botão de baixar.');
	}
});

function dataUrlToPngBlob(dataUrl) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => {
			const canvas = document.createElement('canvas');
			canvas.width = img.naturalWidth;
			canvas.height = img.naturalHeight;
			canvas.getContext('2d').drawImage(img, 0, 0);
			canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Falha ao converter imagem')), 'image/png');
		};
		img.onerror = reject;
		img.src = dataUrl;
	});
}

// --- Baixar ---
document.getElementById('btnLightboxDownload').addEventListener('click', () => {
	if (!currentLightboxDataUrl) return;
	const a = document.createElement('a');
	a.href = currentLightboxDataUrl;
	a.download = `anonimus_${Date.now()}.jpg`;
	document.body.appendChild(a);
	a.click();
	a.remove();
});

// ==========================================
// 5. INTERFACE (UI)
// ==========================================
const chatScreen = document.getElementById('chatScreen');
const messagesArea = document.getElementById('chatMessagesArea');
const nameEl = document.getElementById('chatTargetName');
const statusEl = document.getElementById('chatStatus');
const avatarEl = document.getElementById('chatTargetAvatar');
const genderIconEl = document.getElementById('chatTargetGenderIcon');
const btnSkip = document.getElementById('btnSkip');

function setEstado(estado, nome, status) {
	chatScreen.dataset.estado = estado;
	nameEl.textContent = nome;
	statusEl.textContent = status;
	resetSkipConfirm();
	if (estado !== 'conectado' && recordingState !== 'idle') cancelRecording(); // solta o microfone
}

function setGenderIcon(gender) {
	const known = { masculino: ['mars', 'gender-male', 'Masculino'], feminino: ['venus', 'gender-female', 'Feminino'] }[gender];
	genderIconEl.toggleAttribute('hidden', !known);
	if (!known) return;
	setIcon(genderIconEl, known[0]);
	genderIconEl.classList.remove('gender-male', 'gender-female');
	genderIconEl.classList.add(known[1]);
	genderIconEl.setAttribute('aria-label', known[2]);
}

function setSearchingUI() {
	setEstado('procurando', 'Anonimus.space', 'Procurando alguém');
	setGenderIcon(null);
	avatarEl.hidden = true;
}

function setEndedUI(titulo, motivo) {
	// Com o nome mantido, dá para saber de quem era a conversa que ficou na tela.
	const tinhaConversa = chatScreen.dataset.estado === 'conectado';
	setEstado('encerrado', tinhaConversa ? nameEl.textContent : titulo, tinhaConversa ? titulo : '');
	document.getElementById('endReason').textContent = motivo;
	document.getElementById('btnNext').textContent = amigo ? 'Voltar aos amigos' : tinhaConversa ? 'Encontrar outra pessoa' : 'Tentar de novo';
	btnReportEnd.hidden = !tinhaConversa; // dá para denunciar quem já saiu
	if (leaveDialog.open) leaveDialog.close();
	messagesArea.scrollTop = messagesArea.scrollHeight;
}

function setPartnerUI(partnerInfo) {
	const nome = String(partnerInfo.name || 'Anônimo').slice(0, 40);
	setEstado('conectado', nome, '');
	setGenderIcon(partnerInfo.gender);

	const temFoto = typeof partnerInfo.avatar === 'string' && partnerInfo.avatar.startsWith('data:image');
	avatarEl.hidden = !temFoto;
	if (temFoto) avatarEl.src = partnerInfo.avatar;

	const inicio = document.createElement('div');
	inicio.className = 'inicio';
	const titulo = document.createElement('strong');
	titulo.textContent = `Você encontrou ${nome}`;
	inicio.append(titulo, 'Mande a primeira mensagem.', cartaoPergunta());
	messagesArea.replaceChildren(inicio);
	registro = [];
	prepararContato(nome);

	if (matchMedia('(pointer: fine)').matches) chatInput.focus(); // no celular, abriria o teclado
}

// A mesma pergunta aparece para os dois. O botão só preenche o campo: quem decide enviar é a pessoa.
function cartaoPergunta() {
	const cartao = document.createElement('div');
	cartao.className = 'pergunta';
	const rotulo = document.createElement('span');
	rotulo.textContent = 'Pergunta da noite';
	const pergunta = document.createElement('q');
	pergunta.textContent = perguntaDaNoite();
	const usar = document.createElement('button');
	usar.type = 'button';
	usar.className = 'botao botao-suave';
	usar.textContent = 'Usar esta pergunta';
	usar.addEventListener('click', () => {
		chatInput.value = pergunta.textContent;
		chatInput.dispatchEvent(new Event('input'));
		chatInput.focus();
	});
	cartao.append(rotulo, pergunta, usar);
	return cartao;
}

let inserirAntes = null;

// Toda bolha entra por aqui: tira a mensagem de início e rola até o fim.
function addBubble(bubble) {
	const inicio = messagesArea.querySelector('.inicio');
	if (inicio) inicio.remove();
	messagesArea.insertBefore(bubble, inserirAntes);
	if (inserirAntes) return; // mensagens antigas entram sem mexer na leitura
	messagesArea.scrollTop = messagesArea.scrollHeight;
}

function parseSimpleMarkdown(rawText) {
	// 1. Escapa HTML para evitar injeção de código pelo parceiro remoto
	let text = rawText
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');

	// 2. Código: protege o conteúdo antes de aplicar as outras formatações
	const codeBlocks = [];
	text = text.replace(/`(.+?)`/g, (match, content) => {
		codeBlocks.push(content);
		return `\u0000${codeBlocks.length - 1}\u0000`;
	});

	// 3. Sublinhado (__texto__) — antes do itálico para não conflitar
	text = text.replace(/__(.+?)__/g, '<u>$1</u>');

	// 4. Negrito (*texto*)
	text = text.replace(/\*(.+?)\*/g, '<strong>$1</strong>');

	// 5. Itálico (_texto_)
	text = text.replace(/_(.+?)_/g, '<em>$1</em>');

	// 6. Riscado (~texto~)
	text = text.replace(/~(.+?)~/g, '<s>$1</s>');

	// 7. Restaura os blocos de código
	text = text.replace(/\u0000(\d+)\u0000/g, (match, index) => `<code>${codeBlocks[Number(index)]}</code>`);

	// 8. Preserva quebras de linha
	return text.replace(/\n/g, '<br>');
}

// Fica só na memória. Sai daqui apenas se a pessoa denunciar e autorizar a cópia.
const MAX_REGISTRO = 300;
const MAX_TEXTO = 18000;    // as regras do banco aceitam 20 mil caracteres só de texto
const MAX_MIDIA = 1900000;  // e 2 milhões com fotos e áudios
const LADO_FOTO_COPIA = 800;
let registro = [];

// lerMidia devolve uma promessa de Blob; só é chamada se a cópia for enviada.
function registrar(type, texto, lerMidia = null) {
	if (inserirAntes) return; // a cópia leva só as mais recentes
	registro.push({ de: type === 'sent' ? 'denunciante' : 'denunciado', texto: texto.slice(0, 2000), ts: Date.now(), lerMidia });
	if (registro.length > MAX_REGISTRO) registro.shift();
}

const lerUrl = url => fetch(url).then(r => r.blob());

async function midiaParaCopia(lerMidia) {
	const blob = await lerMidia();
	const dataUrl = blob.type.startsWith('image/')
		? await resizeImageFile(blob, LADO_FOTO_COPIA, 0.6)
		: `data:${blob.type};base64,${await blobToBase64(blob)}`;
	const [cabecalho, base64] = dataUrl.split(';base64,');
	return { mime: cabecalho.slice(5), base64 };
}

// As mensagens mais recentes que couberem, com o tempo em segundos desde a primeira.
async function copiaDaConversa(comMidia) {
	const inicio = registro[0].ts;
	const itens = registro.map(({ de, texto, ts, lerMidia }) => ({ lerMidia, msg: { de, texto, seg: Math.round((ts - inicio) / 1000) } }));
	while (JSON.stringify(itens.map(i => i.msg)).length > MAX_TEXTO) itens.shift();

	let resta = MAX_MIDIA;
	for (const { lerMidia, msg } of comMidia ? [...itens].reverse() : []) {
		if (!lerMidia || resta < 20000) continue; // sem espaço, fica só o "[foto]"
		try {
			const midia = await midiaParaCopia(lerMidia);
			if (midia.base64.length > resta) continue;
			msg.midia = midia;
			resta -= midia.base64.length + 200;
		} catch (erro) {
			console.warn('Mídia fora da cópia:', erro);
		}
	}
	return JSON.stringify(itens.map(i => i.msg));
}

function printMessage(text, type) {
	registrar(type, text);
	const bubble = document.createElement('div');
	bubble.className = `message-bubble ${type}`;
	bubble.innerHTML = `<p>${parseSimpleMarkdown(text)}</p>`;
	addBubble(bubble);
	return bubble;
}

// ---------- Manter contato ----------
// Os dois precisam querer. O pedido fica no banco, e a mensagem no chat só avisa.
const btnContato = document.getElementById('btnContato');
let contato = {}; // { uid, nome, estado: 'nada' | 'pedi' | 'pediram' | 'sim' }

function estadoContato(estado) {
	contato.estado = estado;
	const [icone, rotulo] = {
		pedi: ['user-check', 'Pedido de contato enviado'],
		sim: ['user-check', 'Vocês são amigos']
	}[estado] || ['user-plus', 'Manter contato'];
	setIcon(btnContato, icone);
	btnContato.setAttribute('aria-label', rotulo);
	btnContato.disabled = estado === 'pedi' || estado === 'sim';
	btnContato.classList.toggle('feito', btnContato.disabled);
}

function notaNoChat(texto) {
	const nota = document.createElement('p');
	nota.className = 'nota-chat';
	nota.textContent = texto;
	addBubble(nota);
}

function prepararContato(nome) {
	const este = contato = { uid: parceiro(), nome };
	estadoContato('nada');
	comFirebase(() => ehContato(este.uid)).then(sim => { if (sim && contato === este) estadoContato('sim'); }).catch(() => {});
}

async function viramosContatos() {
	document.querySelector('.pedido-contato')?.remove();
	estadoContato('sim');
	notaNoChat(`Você e ${contato.nome} agora são amigos. Para conversar de novo, abra Amigos na tela inicial.${
		await temConta() ? '' : ' Entre com o Google nas configurações para não perder seus amigos.'}`);
}

async function aceitar() {
	const este = contato;
	await comFirebase(() => aceitarContato(este.uid, myData));
	if (contato !== este) return;
	enviar(JSON.stringify({ type: 'contato-aceito' }));
	viramosContatos();
}

btnContato.addEventListener('click', async () => {
	const este = contato;
	const antes = este.estado;
	btnContato.disabled = true;
	try {
		if (antes === 'pediram') return await aceitar();
		await comFirebase(() => pedirContato(este.uid, myData));
		if (contato !== este) return;
		estadoContato('pedi');
		enviar(JSON.stringify({ type: 'contato-pedido' }));
		notaNoChat(`Pedido enviado. Se ${este.nome} aceitar, vocês viram amigos e podem conversar de novo.`);
	} catch (erro) {
		console.error('Falha no contato:', erro);
		if (contato !== este) return;
		estadoContato(antes);
		avisar('Não deu para enviar o pedido. Tente de novo.');
	}
});

function chegouPedido() {
	if (contato.estado === 'sim' || contato.estado === 'pediram') return;
	if (contato.estado === 'pedi') { // os dois pediram: já está combinado
		aceitar().catch(erro => console.error('Falha no contato:', erro));
		return;
	}
	estadoContato('pediram');
	const este = contato;
	const cartao = document.createElement('div');
	cartao.className = 'pedido-contato';
	const texto = document.createElement('p');
	const nome = document.createElement('strong');
	nome.textContent = este.nome;
	texto.append(nome, ' quer manter contato com você.');
	const acoes = document.createElement('div');
	const botao = (rotulo, classe, acao) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = classe;
		b.textContent = rotulo;
		b.addEventListener('click', async () => {
			acoes.querySelectorAll('button').forEach(x => { x.disabled = true; });
			try {
				await acao();
			} catch (erro) {
				console.error('Falha no contato:', erro);
				acoes.querySelectorAll('button').forEach(x => { x.disabled = false; });
				avisar('Não deu certo. Tente de novo.');
			}
		});
		acoes.append(b);
	};
	botao('Agora não', 'botao botao-suave', async () => {
		await comFirebase(() => recusarContato(este.uid)); // quem pediu não é avisado
		cartao.remove();
		if (contato === este) estadoContato('nada');
	});
	botao('Aceitar', 'botao', aceitar);
	cartao.append(texto, acoes);
	addBubble(cartao);
}

function skipPartner() {
	if (amigo) return location.replace('contatos.html');
	messagesArea.replaceChildren();
	procurar(myData, eventosDaConexao);
}

// Pular apaga a conversa, então pede um segundo toque.
let skipTimer = null;
function resetSkipConfirm() {
	clearTimeout(skipTimer);
	btnSkip.classList.remove('confirmar');
	document.getElementById('skipLabel').textContent = 'Pular';
}

btnSkip.addEventListener('click', () => {
	if (btnSkip.classList.contains('confirmar')) {
		skipPartner();
		return;
	}
	btnSkip.classList.add('confirmar');
	document.getElementById('skipLabel').textContent = 'Confirmar';
	skipTimer = setTimeout(resetSkipConfirm, 3000);
});
mostrarAgenda(document.getElementById('agendaContagem'), document.getElementById('agendaHorario'));
ligarConvite(document.getElementById('btnConvidar'));

const btnNext = document.getElementById('btnNext');
btnNext.addEventListener('click', skipPartner);

const leaveDialog = document.getElementById('leaveDialog');
const goHome = () => { window.location.href = 'index.html'; };

document.getElementById('btnBackChat').addEventListener('click', () => {
	if (amigo) {
		// Uma mensagem recém-enviada ainda pode estar saindo.
		Promise.race([esperarEnvios(), new Promise(ok => setTimeout(ok, 2000))]).then(() => { window.location.href = 'contatos.html'; });
	} else if (conectado()) {
		leaveDialog.returnValue = '';
		leaveDialog.showModal();
	} else {
		goHome();
	}
});
leaveDialog.addEventListener('close', () => { if (leaveDialog.returnValue === 'sair') goHome(); });

const reportDialog = document.getElementById('reportDialog');
const btnReportEnd = document.getElementById('btnReportEnd');

const openReport = () => {
	document.getElementById('reportForm').reset();
	reportDialog.returnValue = '';
	reportDialog.showModal();
};
document.getElementById('btnReport').addEventListener('click', openReport);
btnReportEnd.addEventListener('click', openReport);

const copyDialog = document.getElementById('copyDialog');

reportDialog.addEventListener('close', () => {
	const acao = reportDialog.returnValue;
	if (acao !== 'denunciar' && acao !== 'bloquear') return;
	if (acao === 'bloquear') return concluir(null, null);
	if (!registro.length) return concluir(motivoEscolhido(), null); // nada para copiar
	const menor = motivoEscolhido() === 'menor';
	document.getElementById('copyComMidia').hidden = menor;
	document.getElementById('copySemMidia').hidden = !menor;
	copyDialog.returnValue = '';
	copyDialog.showModal();
});

copyDialog.addEventListener('close', () => {
	if (copyDialog.returnValue === 'com') concluir(motivoEscolhido(), copiaDaConversa(motivoEscolhido() !== 'menor'));
	else if (copyDialog.returnValue === 'sem') concluir(motivoEscolhido(), null);
	else { // Voltar mantém o motivo marcado
		reportDialog.returnValue = '';
		reportDialog.showModal();
	}
});

const motivoEscolhido = () => new FormData(document.getElementById('reportForm')).get('motivo');

async function concluir(motivo, copia) {
	const denuncia = !!motivo;
	const envio = amigo ? prepararDenuncia(amigo).then(() => bloquear(motivo, copia)) : bloquear(motivo, copia); // já encerra a conversa, sem esperar a rede
	if (chatScreen.dataset.estado === 'conectado') setEndedUI('Conversa encerrada', '');
	messagesArea.replaceChildren();
	btnReportEnd.hidden = true;
	const motivoEl = document.getElementById('endReason');
	motivoEl.textContent = denuncia ? 'Enviando denúncia…' : 'Bloqueando…';
	btnNext.disabled = true; // buscar de novo antes do fim poderia trazer a mesma pessoa
	try {
		await envio;
		registro = [];
		motivoEl.textContent = denuncia ? 'Denúncia enviada. Vocês não vão se encontrar de novo.' : 'Pessoa bloqueada. Vocês não vão se encontrar de novo.';
	} catch (erro) {
		console.error('Falha ao bloquear:', erro);
		motivoEl.textContent = 'Não deu para enviar. Verifique sua internet e tente de novo.';
		btnReportEnd.hidden = false;
	} finally {
		btnNext.disabled = false;
	}
}

window.addEventListener('pagehide', encerrar); // avisa o parceiro na hora
window.addEventListener('pageshow', e => { if (e.persisted) skipPartner(); });

// ==========================================
// 6. CONVERSA COM UM AMIGO
// ==========================================
// O histórico vem do próprio navegador. Só dá para escrever enquanto a outra pessoa está online.
const POR_PAGINA = 50;
let amigoOnline = false;
let aindaAmigos = true;
let eu = null;
let desenhando = Promise.resolve(); // em ordem, mesmo que as leituras terminem fora dela
let maisAntiga = Infinity;

function mandarAoAmigo(conteudo) {
	if (!amigoOnline) return false;
	if (!cabe(conteudo)) {
		avisar('Este arquivo é grande demais para enviar.');
		return false;
	}
	mandar(eu, amigo, conteudo).catch(erro => {
		console.error(erro);
		avisar('Não deu para guardar a mensagem. O armazenamento do navegador pode estar cheio.');
	});
	return true;
}

function mostrarSituacao() {
	const nome = nameEl.textContent;
	chatScreen.toggleAttribute('data-offline', !amigoOnline);
	document.getElementById('btnReport').hidden = !aindaAmigos;
	statusEl.textContent = !aindaAmigos ? 'Não é mais seu amigo' : amigoOnline ? 'Online agora' : 'Offline';
	document.getElementById('amigoNota').textContent = aindaAmigos
		? `${nome} está offline. Dá para enviar mensagens quando voltar.`
		: 'Vocês não são mais amigos. A conversa continua só neste aparelho.';
	if (!amigoOnline && recordingState !== 'idle') cancelRecording();
}

function mostrarAmigo({ nome, foto }) {
	nameEl.textContent = nome;
	avatarEl.hidden = !foto;
	if (foto) avatarEl.src = foto;
	document.title = `${nome} | Anonimus.space`;
}

const hora = n => new Date(n).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dia = n => new Date(n).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

function desenharMensagem(m) {
	const lado = m.de === 'eu' ? 'sent' : 'received';
	const { conteudo } = m;
	const bolha = conteudo.type === 'text' ? printMessage(conteudo.text, lado)
		: conteudo.type === 'image' ? printImageMessage(`data:image/jpeg;base64,${conteudo.data}`, conteudo.caption, lado)
		: printAudioMessage({ url: URL.createObjectURL(base64ToBlob(conteudo.data, conteudo.mime)), duration: conteudo.duration, peaks: conteudo.peaks }, lado);
	if (!inserirAntes) registro.at(-1).ts = m.n;
	bolha.dataset.id = m.id;
	bolha.dataset.dia = dia(m.n);
	const rodape = document.createElement('div');
	rodape.className = 'bolha-rodape';
	bolha.append(rodape);
	mostrarEntrega(bolha, m);
}

function mostrarEntrega(bolha, m) {
	const estado = m.estado === 'enviando' && !envioEmAndamento(m.id) ? 'falhou' : m.estado; // a página fechou no meio
	const rodape = bolha.querySelector('.bolha-rodape');
	rodape.textContent = [hora(m.n), { enviando: 'Enviando…', entregue: 'Entregue', falhou: 'Não entregue' }[estado]].filter(Boolean).join(' · ');
	if (estado !== 'falhou') return;
	const denovo = document.createElement('button');
	denovo.type = 'button';
	denovo.textContent = 'Tentar de novo';
	denovo.addEventListener('click', () => {
		if (amigoOnline) mandarDeNovo(eu, amigo, m.id).catch(erro => console.error(erro));
		else avisar('Espere a pessoa ficar online.');
	});
	rodape.append(' ', denovo);
}

function separarDias() {
	messagesArea.querySelectorAll('.dia').forEach(e => e.remove());
	let anterior = null;
	for (const bolha of messagesArea.querySelectorAll('[data-dia]')) {
		if (bolha.dataset.dia !== anterior) {
			const marca = document.createElement('p');
			marca.className = 'nota-chat dia';
			marca.textContent = anterior = bolha.dataset.dia;
			bolha.before(marca);
		}
	}
}

async function carregarAnteriores() {
	const mensagens = await lerConversa(eu, amigo, POR_PAGINA, maisAntiga);
	document.getElementById('anteriores')?.remove();
	const altura = messagesArea.scrollHeight - messagesArea.scrollTop;
	const primeiraVez = maisAntiga === Infinity;
	inserirAntes = primeiraVez ? null : messagesArea.firstChild;
	mensagens.forEach(desenharMensagem);
	inserirAntes = null;
	if (mensagens.length) maisAntiga = mensagens[0].n;
	separarDias();
	if (mensagens.length === POR_PAGINA) {
		const mais = document.createElement('button');
		mais.type = 'button';
		mais.id = 'anteriores';
		mais.className = 'botao botao-suave';
		mais.textContent = 'Mostrar mensagens anteriores';
		mais.addEventListener('click', () => { mais.disabled = true; carregarAnteriores(); });
		messagesArea.prepend(mais);
	}
	messagesArea.scrollTop = primeiraVez ? messagesArea.scrollHeight : messagesArea.scrollHeight - altura;
	if (primeiraVez && !mensagens.length) mostrarConversaVazia();
}

function mostrarConversaVazia() {
	const inicio = document.createElement('div');
	inicio.className = 'inicio';
	const titulo = document.createElement('strong');
	titulo.textContent = 'Nenhuma mensagem ainda';
	inicio.append(titulo, 'As conversas com amigos ficam guardadas só neste aparelho.');
	messagesArea.replaceChildren(inicio);
}

const lerNovas = () => { if (!document.hidden) marcarLidas(eu, amigo).catch(erro => console.warn(erro)); };

async function mudouConversa({ tipo, id }) {
	if (tipo === 'apagada') {
		registro = [];
		maisAntiga = Infinity;
		mostrarConversaVazia();
		return;
	}
	const m = await lerMensagem(eu, amigo, id);
	const bolha = messagesArea.querySelector(`[data-id="${CSS.escape(id)}"]`);
	if (!m) return;
	if (bolha) return mostrarEntrega(bolha, m);
	if (tipo !== 'nova') return;
	desenharMensagem(m);
	maisAntiga = Math.min(maisAntiga, m.n);
	separarDias();
	messagesArea.scrollTop = messagesArea.scrollHeight;
	lerNovas();
}

async function abrirAmigo() {
	if (!/^[\w-]{1,128}$/.test(amigo)) return location.replace('contatos.html');
	chatScreen.dataset.amigo = '';
	setEstado('conectado', 'Amigo', '');
	document.getElementById('btnBackChat').setAttribute('aria-label', 'Voltar aos amigos');
	eu = await entrar();
	const conhecida = (await lerPessoas(eu)).find(p => p.outro === amigo);
	if (conhecida) mostrarAmigo(conhecida);
	mostrarSituacao();

	aoMudarConversas(m => {
		if (m.eu !== eu || m.outro !== amigo) return;
		desenhando = desenhando.then(() => mudouConversa(m)).catch(erro => console.error(erro));
	});
	desenhando = desenhando.then(carregarAnteriores).then(lerNovas);
	await desenhando;
	document.addEventListener('visibilitychange', lerNovas);

	await ficarOnline();
	let online = false;
	const atualizar = () => { amigoOnline = online && aindaAmigos; mostrarSituacao(); };
	onValue(ref(db, `contatos/${eu}/${amigo}`), snap => {
		aindaAmigos = snap.exists();
		if (aindaAmigos) {
			mostrarAmigo(snap.val());
			guardarPessoa(eu, amigo, snap.val()).catch(erro => console.warn(erro));
		}
		atualizar();
	});
	ouvirOnline(amigo, sim => { online = sim; atualizar(); });
	navigator.storage?.persist?.(); // pede ao navegador para não apagar as conversas sozinho
}

const apagarDialog = document.getElementById('apagarDialog');
document.getElementById('btnApagar').addEventListener('click', () => {
	apagarDialog.returnValue = '';
	apagarDialog.showModal();
});
apagarDialog.addEventListener('close', async () => {
	if (apagarDialog.returnValue !== 'sim') return;
	await apagarConversa(eu, amigo);
	avisarMudanca({ tipo: 'apagada', eu, outro: amigo });
	avisar('Conversa apagada deste aparelho.');
});

window.addEventListener('hashchange', () => location.reload()); // aviso de outro amigo tocado aqui dentro

if (amigo) {
	abrirAmigo().catch(erro => {
		console.error(erro);
		avisar('Não deu para abrir a conversa. Recarregue a página.');
	});
} else {
	skipPartner();
}
