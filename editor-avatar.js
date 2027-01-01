// editor-avatar.js - Diálogo para montar o avatar. Devolve a imagem pronta, ou null se cancelar.
import { PARTES, aleatorio, normalizar, desenhar, paraImagem, cor } from './avatar.js';

const CHAVE = 'anonimus_avatar'; // as escolhas, para continuar editando depois

const MODELO = `
	<div class="editor-topo">
		<div class="editor-previa" role="img" aria-label="Seu avatar"></div>
		<div class="editor-topo-texto">
			<h2 id="editor-titulo">Seu avatar</h2>
			<button type="button" class="botao botao-suave" data-acao="aleatorio">Aleatório</button>
		</div>
	</div>
	<div class="editor-abas" role="group" aria-label="Partes do avatar"></div>
	<div class="editor-corpo">
		<div class="editor-cores"></div>
		<div class="editor-opcoes" role="group"></div>
	</div>
	<p class="erro" role="alert"></p>
	<div class="dialogo-acoes">
		<button type="button" class="botao botao-suave" data-acao="cancelar">Cancelar</button>
		<button type="button" class="botao" data-acao="salvar">Usar avatar</button>
	</div>`;

function salvo() {
	try {
		return JSON.parse(localStorage.getItem(CHAVE));
	} catch {
		return null;
	}
}

const degrade = cores => `linear-gradient(to right, ${cores.join(', ')})`;
const PASSOS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function editarAvatar() {
	return new Promise(pronto => {
		let av = normalizar(salvo());
		let parte = PARTES[0];
		let resultado = null;

		const dialogo = document.createElement('dialog');
		dialogo.className = 'dialogo editor';
		dialogo.setAttribute('aria-labelledby', 'editor-titulo');
		dialogo.innerHTML = MODELO;
		document.body.append(dialogo);
		const achar = s => dialogo.querySelector(s);
		const previa = achar('.editor-previa');
		const abas = achar('.editor-abas');
		const cores = achar('.editor-cores');
		const opcoes = achar('.editor-opcoes');

		const mostrarPrevia = () => { previa.innerHTML = desenhar(av); };

		// Cada miniatura é o avatar atual com aquela opção.
		function mostrarMiniaturas() {
			for (const b of opcoes.children) {
				const i = Number(b.dataset.i);
				b.innerHTML = desenhar({ ...av, [parte.id]: i });
				b.setAttribute('aria-pressed', av[parte.id] === i);
			}
		}

		let pedido = 0;
		function atualizar() {
			mostrarPrevia();
			cancelAnimationFrame(pedido);
			pedido = requestAnimationFrame(mostrarMiniaturas);
		}

		function barra(eixo, rotulo) {
			const [campo, tipo] = parte.cor;
			const label = document.createElement('label');
			const range = document.createElement('input');
			range.type = 'range';
			range.min = 0;
			range.max = 100;
			range.value = av[campo][eixo];
			range.dataset.eixo = eixo;
			label.append(rotulo, range);
			range.addEventListener('input', () => {
				av[campo] = { ...av[campo], [eixo]: Number(range.value) };
				pintarBarras();
				atualizar();
			});
			return label;
		}

		// A segunda barra mostra as variações da cor escolhida na primeira.
		function pintarBarras() {
			const [campo, tipo] = parte.cor;
			for (const r of cores.querySelectorAll('input[type=range]')) {
				const a = r.dataset.eixo === 'a';
				r.style.setProperty('--degrade', degrade(PASSOS.map(p => cor(tipo, a ? { a: p, b: 50 } : { a: av[campo].a, b: p }))));
				r.style.setProperty('--atual', cor(tipo, a ? { a: av[campo].a, b: 50 } : av[campo]));
			}
		}

		function mostrarCores() {
			cores.replaceChildren();
			if (!parte.cor) return;
			const [campo, , rotuloA, rotuloB] = parte.cor;
			if (campo === 'corPelos') {
				const label = document.createElement('label');
				label.className = 'igual';
				const caixa = document.createElement('input');
				caixa.type = 'checkbox';
				caixa.checked = av.pelosIguais;
				caixa.addEventListener('change', () => {
					av.pelosIguais = caixa.checked;
					if (!caixa.checked) av.corPelos = { ...av.corCabelo };
					mostrarCores();
					atualizar();
					cores.querySelector('input').focus();
				});
				label.append(caixa, 'Mesma cor do cabelo');
				cores.append(label);
				if (av.pelosIguais) return;
			}
			cores.append(barra('a', rotuloA), barra('b', rotuloB));
			pintarBarras();
		}

		function abrir(nova) {
			parte = nova;
			for (const b of abas.children) b.setAttribute('aria-pressed', b.dataset.id === parte.id);
			mostrarCores();
			opcoes.setAttribute('aria-label', parte.nome);
			opcoes.replaceChildren(...(parte.opcoes || []).map(([nome], i) => {
				const b = document.createElement('button');
				b.type = 'button';
				b.dataset.i = i;
				b.setAttribute('aria-label', nome);
				b.title = nome;
				b.addEventListener('click', () => {
					av[parte.id] = i;
					atualizar();
				});
				return b;
			}));
			mostrarMiniaturas();
			achar('.editor-corpo').scrollTop = 0;
		}

		for (const p of PARTES) {
			const b = document.createElement('button');
			b.type = 'button';
			b.dataset.id = p.id;
			b.textContent = p.nome;
			b.addEventListener('click', () => {
				abrir(p);
				b.scrollIntoView({ block: 'nearest', inline: 'center' });
			});
			abas.append(b);
		}

		achar('[data-acao=aleatorio]').addEventListener('click', () => {
			av = aleatorio();
			mostrarCores();
			atualizar();
		});
		achar('[data-acao=cancelar]').addEventListener('click', () => dialogo.close());
		achar('[data-acao=salvar]').addEventListener('click', async () => {
			try {
				resultado = await paraImagem(av);
				localStorage.setItem(CHAVE, JSON.stringify(av));
				dialogo.close();
			} catch (erro) {
				console.error(erro);
				achar('.erro').textContent = 'Não deu para salvar o avatar. Tente de novo.';
			}
		});
		dialogo.addEventListener('close', () => {
			dialogo.remove();
			pronto(resultado);
		});

		mostrarPrevia();
		abrir(parte);
		dialogo.showModal();
	});
}
