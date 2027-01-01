// tema.js - Carregado no <head>, antes do CSS, para não piscar o tema errado.
// Qualquer botão com o atributo data-tema alterna entre claro e escuro.
(function () {
	const CHAVE = 'anonimus_theme';  // light | dark | sistema
	const CHAVE_TEXTO = 'anonimus_texto'; // tamanho da letra, em %
	const TAMANHOS = ['100', '112', '125'];
	const raiz = document.documentElement;
	const sistema = matchMedia('(prefers-color-scheme: dark)');
	const ler = chave => { try { return localStorage.getItem(chave); } catch { return null; } };
	const gravar = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch { /* sem armazenamento */ } };
	const temaSalvo = () => ler(CHAVE) || 'dark'; // sem preferência salva, o padrão é escuro
	const textoSalvo = () => TAMANHOS.includes(ler(CHAVE_TEXTO)) ? ler(CHAVE_TEXTO) : '100';

	function aplicar() {
		const tema = temaSalvo();
		const escuro = tema === 'sistema' ? sistema.matches : tema !== 'light';
		raiz.classList.toggle('dark-theme', escuro);
		raiz.style.fontSize = `${textoSalvo()}%`;
		document.querySelector('meta[name="theme-color"]').content = escuro ? '#14090d' : '#fff1f2';
		document.querySelectorAll('[data-tema]').forEach(botao => {
			botao.setAttribute('aria-label', escuro ? 'Usar tema claro' : 'Usar tema escuro');
			botao.querySelector('use').setAttribute('href', `icones.svg#${escuro ? 'sun' : 'moon'}`);
		});
	}

	function definirTema(valor) {
		gravar(CHAVE, valor);
		aplicar();
	}

	window.aparencia = {
		temaSalvo, textoSalvo, definirTema,
		definirTexto(valor) {
			gravar(CHAVE_TEXTO, valor);
			aplicar();
		}
	};

	aplicar();
	sistema.addEventListener('change', aplicar);
	document.addEventListener('DOMContentLoaded', () => {
		aplicar();
		document.querySelectorAll('[data-tema]').forEach(botao => botao.addEventListener('click', () => {
			definirTema(raiz.classList.contains('dark-theme') ? 'light' : 'dark');
		}));
	});
})();
