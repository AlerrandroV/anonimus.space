// historico.js - Conversas com amigos, guardadas só neste navegador (IndexedDB). Nada daqui vai para um servidor.
// Cada registro pertence a uma conta (eu), para que outra conta no mesmo navegador não o veja.
let aberto = null;

function abrir() {
	aberto ??= new Promise((ok, falha) => {
		const pedido = indexedDB.open('anonimus', 1);
		pedido.onupgradeneeded = () => {
			const banco = pedido.result;
			const mensagens = banco.createObjectStore('mensagens', { keyPath: ['eu', 'outro', 'id'] });
			mensagens.createIndex('ordem', ['eu', 'outro', 'n']);
			mensagens.createIndex('novas', ['eu', 'nova', 'outro']); // só entra quem tem o campo "nova"
			banco.createObjectStore('pessoas', { keyPath: ['eu', 'outro'] });
			banco.createObjectStore('chaves', { keyPath: 'eu' });
		};
		pedido.onsuccess = () => ok(pedido.result);
		pedido.onerror = () => falha(pedido.error);
	}).catch(erro => { aberto = null; throw erro; });
	return aberto;
}

const pronto = pedido => new Promise((ok, falha) => {
	pedido.onsuccess = () => ok(pedido.result);
	pedido.onerror = () => falha(pedido.error);
});

// Só termina quando o navegador confirma que gravou.
async function gravar(loja, acao) {
	const transacao = (await abrir()).transaction(loja, 'readwrite');
	const fim = new Promise((ok, falha) => {
		transacao.oncomplete = ok;
		transacao.onabort = transacao.onerror = () => falha(transacao.error);
	});
	acao(transacao.objectStore(loja));
	await fim;
}
const ler = async loja => (await abrir()).transaction(loja).objectStore(loja);

const tudoDe = (...inicio) => IDBKeyRange.bound(inicio, [...inicio, []]); // em IndexedDB, uma lista vem depois de qualquer texto ou número

// ---------- Mensagens: { eu, outro, id, n, de: 'eu' | 'outro', conteudo, estado?, nova? } ----------
export const guardarMensagem = m => gravar('mensagens', loja => loja.put(m));
export const lerMensagem = async (eu, outro, id) => pronto((await ler('mensagens')).get([eu, outro, id]));

// As últimas antes de um ponto, da mais antiga para a mais nova.
export async function lerConversa(eu, outro, limite, antesDe = Infinity) {
	const indice = (await ler('mensagens')).index('ordem');
	const achadas = [];
	return new Promise((ok, falha) => {
		const cursor = indice.openCursor(IDBKeyRange.bound([eu, outro], [eu, outro, antesDe], false, true), 'prev');
		cursor.onerror = () => falha(cursor.error);
		cursor.onsuccess = () => {
			if (!cursor.result || achadas.length === limite) return ok(achadas.reverse());
			achadas.push(cursor.result.value);
			cursor.result.continue();
		};
	});
}

// uid do amigo -> quantas mensagens não lidas
export async function contarNovas(eu) {
	const chaves = await pronto((await ler('mensagens')).index('novas').getAllKeys(tudoDe(eu, 1)));
	const total = {};
	for (const [, outro] of chaves) total[outro] = (total[outro] || 0) + 1;
	return total;
}

export const marcarLidas = (eu, outro) => gravar('mensagens', loja => {
	loja.index('novas').openCursor(IDBKeyRange.only([eu, 1, outro])).onsuccess = e => {
		const cursor = e.target.result;
		if (!cursor) return;
		const { nova, ...lida } = cursor.value;
		cursor.update(lida);
		cursor.continue();
	};
});

export const apagarConversa = (eu, outro) => gravar('mensagens', loja => loja.delete(tudoDe(eu, outro)));

// ---------- Nome e foto, para a conversa continuar legível se o contato acabar ----------
export const guardarPessoa = (eu, outro, { nome, foto }) => gravar('pessoas', loja => loja.put({ eu, outro, nome, foto }));
export const lerPessoas = async eu => pronto((await ler('pessoas')).getAll(tudoDe(eu)));
export const esquecerPessoa = async (eu, outro) => {
	await apagarConversa(eu, outro);
	await gravar('pessoas', loja => loja.delete([eu, outro]));
};

// ---------- Chave deste navegador ----------
export const lerChave = async eu => (await pronto((await ler('chaves')).get(eu)))?.par;
// add falha se outra aba gravou primeiro; nesse caso vale a dela.
export async function guardarChave(eu, par) {
	await gravar('chaves', loja => loja.add({ eu, par })).catch(() => {});
	return lerChave(eu);
}

export async function apagarTudo(eu) {
	await gravar('mensagens', loja => loja.delete(tudoDe(eu)));
	await gravar('pessoas', loja => loja.delete(tudoDe(eu)));
	await gravar('chaves', loja => loja.delete(eu));
}
