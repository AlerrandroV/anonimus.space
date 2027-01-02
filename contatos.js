// contatos.js - Manter contato com quem você conheceu no chat. Os dois precisam aceitar.
// As mensagens entre eles ficam em mensageiro.js, e o histórico em historico.js.
import { ref, get, set, remove, update, onValue, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { auth, db, entrar } from "./firebase.js";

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

export async function ouvir(no, aoMudar, aoFalhar) {
	return onValue(ref(db, `${no}/${await entrar()}`), snap => aoMudar(snap.val() || {}), aoFalhar);
}

// Trocar de página derruba a presença por um instante; só depois disso a pessoa conta como offline.
export function ouvirOnline(uid, aoMudar) {
	let espera;
	let online = null;
	const mudar = sim => { if (sim !== online) aoMudar(online = sim); };
	const parar = onValue(ref(db, `usuarios_online/${uid}`), snap => {
		clearTimeout(espera);
		if (snap.exists() || online === null) mudar(snap.exists());
		else espera = setTimeout(() => mudar(false), 5000);
	}, () => {});
	return () => { clearTimeout(espera); parar(); };
}

export async function temConta() {
	await entrar();
	return !!auth && !!auth.currentUser && !auth.currentUser.isAnonymous;
}

export const linkDaConversa = uid => `chat.html#amigo=${encodeURIComponent(uid)}`;
