// tema.js - Carregado no <head>, antes do CSS, para não piscar o tema errado.
// Qualquer botão com o atributo data-tema alterna entre claro e escuro.
(function () {
	const CHAVE = 'anonimus_theme';
	const raiz = document.documentElement;
	const ler = () => { try { return localStorage.getItem(CHAVE); } catch { return null; } };

	function aplicar(escuro) {
		raiz.classList.toggle('dark-theme', escuro);
		document.querySelector('meta[name="theme-color"]').content = escuro ? '#14090d' : '#fff1f2';
		document.querySelectorAll('[data-tema]').forEach(botao => {
			botao.setAttribute('aria-label', escuro ? 'Usar tema claro' : 'Usar tema escuro');
			botao.querySelector('use').setAttribute('href', `icones.svg#${escuro ? 'sun' : 'moon'}`);
		});
	}

	aplicar(ler() !== 'light'); // sem preferência salva, o padrão é escuro
	document.addEventListener('DOMContentLoaded', () => {
		aplicar(raiz.classList.contains('dark-theme'));
		document.querySelectorAll('[data-tema]').forEach(botao => botao.addEventListener('click', () => {
			const escuro = !raiz.classList.contains('dark-theme');
			aplicar(escuro);
			try { localStorage.setItem(CHAVE, escuro ? 'dark' : 'light'); } catch { /* sem armazenamento */ }
		}));
	});
})();
