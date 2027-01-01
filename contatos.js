// contatos.js - Manter contato com quem você conheceu no chat. Os dois precisam aceitar.
// As conversas continuam sem histórico: "chamar" abre uma sala nova, igual à do chat.
import { ref, get, set, remove, update, onValue, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { auth, db, entrar } from "./firebase.js";
import { CHAVE_FOTO } from "./foto.js";

const MAX_FOTO = 60000; // os mesmos limites de database.rules.json
const FOTO = 'data:image/jpeg;base64,';

// O nome e a foto usados no chat. O @ nunca entra aqui.
const cartao = ({ name, avatar }) => ({
	nome: (name || 'Anônimo').slice(0, 40),
	ts: serverTimestamp(),
	...(typeof avatar === 'string' && avatar.startsWith(FOTO) && avatar.length <= MAX_FOTO && { foto: avatar })
});

export async function pedirContato(uid, perfil) {
	const eu = await entrar();
	await set(ref(db, `pedidos/${uid}/${eu}`), cartao(perfil));
}

export async function aceitarContato(uid, perfil) {
	const eu = await entrar();
	const pedido = (await get(ref(db, `pedidos/${eu}/${uid}`))).val();
	if (!pedido) {
		if (await ehContato(uid)) return; // o outro lado aceitou primeiro
		throw new Error('Pedido não existe mais');
	}
	await update(ref(db), {
		[`contatos/${eu}/${uid}`]: { ...pedido, ts: serverTimestamp() },
		[`contatos/${uid}/${eu}`]: cartao(perfil),
		[`pedidos/${eu}/${uid}`]: null,
		[`pedidos/${uid}/${eu}`]: null
	});
}

export async function recusarContato(uid) {
	await remove(ref(db, `pedidos/${await entrar()}/${uid}`));
}

export async function ehContato(uid) {
	return (await get(ref(db, `contatos/${await entrar()}/${uid}/ts`))).exists();
}

export async function removerContato(uid) {
	const eu = await entrar();
	await update(ref(db), { [`contatos/${eu}/${uid}`]: null, [`contatos/${uid}/${eu}`]: null });
}

export async function recusarChamada(uid, sala) {
	const eu = await entrar();
	await update(ref(db), { [`chamados/${eu}/${uid}`]: null, [`salas/${sala}`]: null });
}

export async function ouvir(no, aoMudar, aoFalhar) {
	return onValue(ref(db, `${no}/${await entrar()}`), snap => aoMudar(snap.val() || {}), aoFalhar);
}

export const ouvirOnline = (uid, aoMudar) => onValue(ref(db, `usuarios_online/${uid}`), snap => aoMudar(snap.exists()), () => {});

export async function temConta() {
	await entrar();
	return !!auth && !!auth.currentUser && !auth.currentUser.isAnonymous;
}

// ---------- Passagem para a tela de chat ----------
const CHAVE_CHAMADA = 'anonimus_chamada';

export function perfilDoChat() {
	const ler = (onde, chave) => { try { return JSON.parse(onde.getItem(chave)); } catch { return null; } };
	return {
		name: 'Anônimo', gender: 'neutro', interest: 'neutro', privado: localStorage.getItem('anonimus_privado') !== 'nao',
		...(ler(sessionStorage, 'anonimus_my_data') || ler(localStorage, 'anonimus_ultimo')),
		avatar: localStorage.getItem(CHAVE_FOTO) || ''
	};
}

export function abrirConversa(uid, nome, sala = null) {
	sessionStorage.setItem('anonimus_my_data', JSON.stringify(perfilDoChat()));
	sessionStorage.setItem(CHAVE_CHAMADA, JSON.stringify({ uid, nome, sala }));
	location.href = 'chat.html#contato';
}

export function pegarChamada() {
	const chamada = location.hash === '#contato' ? JSON.parse(sessionStorage.getItem(CHAVE_CHAMADA) || 'null') : null;
	sessionStorage.removeItem(CHAVE_CHAMADA);
	return chamada;
}
