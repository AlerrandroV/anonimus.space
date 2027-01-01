// agenda.js - Hora do Anonimus, pergunta da noite e convite.
// Para mudar o horário, edite só estas três linhas (horário de Brasília).
const DIAS = [0, 1, 2, 3, 4, 5, 6]; // 0 = domingo ... 6 = sábado
const INICIO = 21 * 60;             // em minutos desde a meia-noite: 21h
const DURACAO = 60;                 // em minutos; precisa terminar até a meia-noite

const PERGUNTAS = [
	'O que você nunca contou para ninguém?',
	'Qual foi a última coisa que te fez rir de verdade?',
	'Se você pudesse recomeçar em outra cidade, qual seria?',
	'Que música você ouve quando ninguém está por perto?',
	'Qual opinião sua quase todo mundo discorda?',
	'O que você queria ser quando era criança?',
	'Qual foi o melhor conselho que você já ignorou?',
	'Que talento inútil você tem?',
	'Se hoje fosse um filme, qual seria o título?',
	'Do que você sente saudade?',
	'Qual comida você defenderia até o fim?',
	'O que você faria com um dia inteiro sem celular?',
	'Qual foi a maior coincidência da sua vida?',
	'Que hábito seu é estranho para os outros?',
	'O que te acalma num dia ruim?',
	'Qual filme todo mundo ama e você não suporta?',
	'O que você aprendeu tarde demais?',
	'Se pudesse jantar com qualquer pessoa, quem seria?',
	'Qual foi a compra mais inútil que você já fez?',
	'Que pergunta você gostaria que te fizessem mais?',
	'O que te dá orgulho, mas você quase não conta?',
	'Qual é o seu plano se a loteria sair amanhã?',
	'Você prefere saber o futuro ou mudar o passado?',
	'Que mentira pequena você conta sempre?',
	'Qual lugar te marcou e por quê?',
	'O que mudou em você no último ano?',
	'Que série você recomendaria de olhos fechados?',
	'Qual medo seu não faz sentido nenhum?',
	'O que você faria se ninguém fosse julgar?',
	'Qual foi a última vez que você mudou de ideia?',
	'Que cheiro te leva de volta à infância?'
];

const MINUTO = 60000;
const DIA = 1440 * MINUTO;
const BRASILIA = -180 * MINUTO; // sem horário de verão desde 2019

const hora = min => `${Math.floor(min / 60) % 24}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
const NOMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function descreverHorario() {
	const dias = DIAS.length === 7 ? 'Todo dia' : DIAS.map(d => NOMES[d]).join(', ').replace(/, ([^,]*)$/, ' e $1');
	return `${dias[0].toUpperCase()}${dias.slice(1)}, das ${hora(INICIO)} às ${hora(INICIO + DURACAO)}`;
}

export function contagemRegressiva(agora = Date.now()) {
	const local = agora + BRASILIA;
	const meiaNoite = Math.floor(local / DIA) * DIA;
	for (let d = 0; d <= 7; d++) {
		const dia = meiaNoite + d * DIA;
		if (!DIAS.includes(new Date(dia).getUTCDay())) continue;
		const falta = dia + INICIO * MINUTO - local;
		if (falta <= -DURACAO * MINUTO) continue; // a de hoje já acabou
		if (falta <= 0) return { aberta: true, texto: `Hora do Anonimus: é agora, até ${hora(INICIO + DURACAO)}` };
		const min = Math.ceil(falta / MINUTO);
		const h = Math.floor(min / 60);
		const tempo = h >= 48 ? `${Math.floor(h / 24)} dias` : h ? `${h}h${min % 60 ? ` ${min % 60}min` : ''}` : `${min}min`;
		return { aberta: false, texto: `Hora do Anonimus em ${tempo}` };
	}
	return { aberta: false, texto: '' };
}

// Muda às 6h, para não trocar no meio da madrugada. É a mesma para todo mundo.
export function perguntaDaNoite(agora = Date.now()) {
	return PERGUNTAS[Math.floor((agora + BRASILIA - 360 * MINUTO) / DIA) % PERGUNTAS.length];
}

// Escreve a contagem nos elementos e a mantém em dia.
export function mostrarAgenda(contagem, horario) {
	const atualizar = () => { contagem.textContent = contagemRegressiva().texto; };
	horario.textContent = descreverHorario();
	atualizar();
	setInterval(atualizar, 10000);
}

export function ligarConvite(botao) {
	const rotulo = botao.textContent;
	let volta;
	const avisar = texto => {
		botao.textContent = texto;
		clearTimeout(volta);
		volta = setTimeout(() => { botao.textContent = rotulo; }, 2500);
	};
	botao.addEventListener('click', async () => {
		const url = 'https://anonimus.space/';
		const text = `Bora conversar com desconhecidos no Anonimus? ${descreverHorario()}. Pergunta da noite: ${perguntaDaNoite()}`;
		if (navigator.share) {
			try {
				await navigator.share({ text, url });
				return;
			} catch (erro) {
				if (erro.name === 'AbortError') return; // a pessoa desistiu
			}
		}
		try {
			await navigator.clipboard.writeText(`${text} ${url}`);
			avisar('Convite copiado');
		} catch {
			avisar('Não deu para copiar');
		}
	});
}
