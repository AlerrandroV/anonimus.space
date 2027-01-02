// conta.js - Conta opcional: entrar com Google ou com @ e senha, perfil e exclusão.
// O chat continua anônimo para quem não entra.
import {
	GoogleAuthProvider, EmailAuthProvider, browserPopupRedirectResolver, linkWithPopup, signInWithPopup, signInWithCredential,
	linkWithCredential, signInWithEmailAndPassword, updatePassword, signOut, deleteUser
} from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
import { ref, get, set, update, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { auth, db, entrar } from "./firebase.js";
import { esquecerNomeEFoto } from "./perfil-local.js";
import { apagarTudo } from "./historico.js";

// O Firebase só aceita senha junto de um e-mail. Usamos um endereço interno, com um código
// sorteado: trocar de @ não muda o login, e o e-mail de verdade nunca fica exposto.
const DOMINIO = '@login.anonimus.space';
export const FORMATO_ARROBA = /^[a-z0-9_]{3,20}$/;

export const limparArroba = texto => texto.trim().replace(/^@/, '').toLowerCase();
const erroCom = codigo => Object.assign(new Error(codigo), { code: codigo });
const ler = async caminho => (await get(ref(db, caminho))).val();

export async function contaAtual() {
	await auth.authStateReady();
	return auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null;
}

// Nada de await antes do popup: alguns navegadores só o abrem logo depois do toque.
export async function entrarComGoogle() {
	const google = new GoogleAuthProvider();
	google.setCustomParameters({ prompt: 'select_account' });
	const usuario = auth.currentUser;
	if (usuario && usuario.isAnonymous) {
		try {
			// Mantém o mesmo uid: bloqueios e suspensões continuam valendo.
			await linkWithPopup(usuario, google, browserPopupRedirectResolver);
		} catch (erro) {
			const credencial = GoogleAuthProvider.credentialFromError(erro);
			if (!credencial || !/credential-already-in-use|email-already-in-use/.test(erro.code)) throw erro;
			await signInWithCredential(auth, credencial); // já tem conta: entra nela
		}
	} else {
		await signInWithPopup(auth, google, browserPopupRedirectResolver);
	}
	await auth.currentUser.getIdToken(true); // as regras do banco precisam ver o login novo
}

export async function entrarComSenha(arroba, senha) {
	arroba = limparArroba(arroba);
	if (!FORMATO_ARROBA.test(arroba)) throw erroCom('auth/invalid-credential');
	await entrar(); // o banco só responde a quem tem algum login, nem que seja anônimo
	const login = await ler(`perfis/${arroba}/login`);
	if (!login) throw erroCom('auth/invalid-credential');
	await signInWithEmailAndPassword(auth, login + DOMINIO, senha);
}

export async function meuPerfil() {
	const arroba = await ler(`contas/${auth.currentUser.uid}/arroba`);
	return arroba ? { arroba, ...await ler(`perfis/${arroba}`) } : null;
}

export async function lerPerfil(arroba) {
	await entrar();
	return ler(`perfis/${arroba}`);
}

export async function arrobaLivre(arroba) {
	return !(await get(ref(db, `perfis/${arroba}`))).exists();
}

const loginComSenha = () => {
	const senha = auth.currentUser.providerData.find(p => p.providerId === 'password');
	return senha && senha.email;
};
export const temSenha = () => !!loginComSenha();

export async function salvarPerfil({ arroba, nome, bio, foto }, atual) {
	const { uid } = auth.currentUser;
	const interno = loginComSenha();
	const mudancas = {
		[`perfis/${arroba}`]: {
			nome, ts: serverTimestamp(),
			...(bio && { bio }),
			...(foto && { foto }),
			...(interno && interno.endsWith(DOMINIO) && { login: interno.slice(0, -DOMINIO.length) })
		}
	};
	if (!atual || atual.arroba !== arroba) {
		if (!await arrobaLivre(arroba)) throw erroCom('arroba-em-uso');
		// Tudo numa operação só: ou troca por inteiro, ou nada muda.
		mudancas[`arrobas/${arroba}`] = uid;
		mudancas[`contas/${uid}/arroba`] = arroba;
		if (atual) {
			mudancas[`arrobas/${atual.arroba}`] = null;
			mudancas[`perfis/${atual.arroba}`] = null;
		}
	}
	await update(ref(db), mudancas);
}

export async function definirSenha(senha, arroba) {
	const usuario = auth.currentUser;
	let email = loginComSenha();
	if (email && !email.endsWith(DOMINIO)) throw erroCom('senha-de-email');
	if (email) {
		await updatePassword(usuario, senha);
	} else {
		const codigo = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
		email = codigo + DOMINIO;
		await linkWithCredential(usuario, EmailAuthProvider.credential(email, senha));
		await usuario.getIdToken(true);
	}
	const perfil = await ler(`perfis/${arroba}`);
	await set(ref(db, `perfis/${arroba}`), { ...perfil, ts: serverTimestamp(), login: email.slice(0, -DOMINIO.length) });
}

export async function sair() {
	await signOut(auth);
	esquecerNomeEFoto();
}

export async function apagarConta() {
	const usuario = auth.currentUser;
	// O Firebase exige login recente para apagar. Conferir antes evita apagar só metade.
	if (Date.now() - Date.parse(usuario.metadata.lastSignInTime) > 4 * 60000) throw erroCom('auth/requires-recent-login');
	const perfil = await meuPerfil();
	if (perfil && !perfil.bloqueado) {
		await update(ref(db), { [`perfis/${perfil.arroba}`]: null, [`arrobas/${perfil.arroba}`]: null, [`contas/${usuario.uid}`]: null });
	}
	const contatos = Object.keys(await ler(`contatos/${usuario.uid}`) || {});
	const limpeza = Object.fromEntries(contatos.flatMap(c => [[`contatos/${usuario.uid}/${c}`, null], [`contatos/${c}/${usuario.uid}`, null]]));
	for (const de of Object.keys(await ler(`pedidos/${usuario.uid}`) || {})) limpeza[`pedidos/${usuario.uid}/${de}`] = null;
	limpeza[`chaves/${usuario.uid}`] = null;
	await update(ref(db), limpeza);
	const { uid } = usuario;
	await deleteUser(usuario);
	await apagarTudo(uid);
	esquecerNomeEFoto();
}

export async function denunciarPerfil(arroba) {
	const uid = await entrar();
	await set(ref(db, `denuncias_perfis/${arroba}/${uid}`), serverTimestamp());
}

export function mensagemDeErro(erro) {
	return {
		'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere pop-ups para este site e tente de novo.',
		'auth/network-request-failed': 'Sem conexão. Verifique sua internet.',
		'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos.',
		'auth/requires-recent-login': 'Por segurança, saia, entre de novo com o Google e repita.',
		'auth/weak-password': 'Use uma senha com pelo menos 8 caracteres.',
		'auth/invalid-credential': '@ ou senha incorretos.',
		'auth/wrong-password': '@ ou senha incorretos.',
		'auth/user-not-found': '@ ou senha incorretos.',
		'auth/unauthorized-domain': 'Este endereço ainda não está autorizado no Firebase.',
		'auth/operation-not-allowed': 'Este tipo de login ainda não está ativado no Firebase.',
		'arroba-em-uso': 'Este @ já tem dono. Escolha outro.',
		'senha-de-email': 'Esta conta já usa senha com e-mail e não pode ter outra.'
	}[erro.code] || 'Não deu certo. Tente de novo em instantes.';
}
