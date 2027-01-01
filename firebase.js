// firebase.js - Configuração única do Firebase, usada pela tela inicial e pelo chat.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-app.js";
import { initializeAuth, browserLocalPersistence, inMemoryPersistence, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";

// Estes valores são públicos por natureza. Quem protege os dados são as regras
// em database.rules.json, que precisam estar publicadas no console do Firebase.
export const firebaseConfig = {
	apiKey: "AIzaSyD7ov1b8hi9vrWiNqGxIUlAbZKtvlt2IY0",
	authDomain: "anonimus-27c23.firebaseapp.com",
	databaseURL: "https://anonimus-27c23-default-rtdb.firebaseio.com",
	projectId: "anonimus-27c23",
	storageBucket: "anonimus-27c23.firebasestorage.app",
	messagingSenderId: "471469525714",
	appId: "1:471469525714:web:a93469102b6b89c18d7b0b",
	measurementId: "G-XL8PYVHSMM"
};

const app = initializeApp(firebaseConfig);

export const db = getDatabase(app);

// A conta anônima fica guardada no navegador: sem isso, abrir outra aba bastaria
// para escapar de um bloqueio ou de uma suspensão.
export const auth = initializeAuth(app, { persistence: [browserLocalPersistence, inMemoryPersistence] });

// Login anônimo: não pede nada ao usuário, só dá a ele um uid que as regras conseguem verificar.
export async function entrar() {
	await auth.authStateReady();
	if (!auth.currentUser) await signInAnonymously(auth);
	return auth.currentUser.uid;
}

export const aoMudarUsuario = avisar => onAuthStateChanged(auth, usuario => avisar(usuario && usuario.uid));
