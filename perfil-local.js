// perfil-local.js - O perfil da tela inicial, lembrado neste navegador. É o único lugar de onde
// o chat, os contatos e o perfil público tiram nome e foto.
export const CHAVE_FOTO = 'anonimus_profile_pic';
const CHAVE = 'anonimus_ultimo';

const ler = (onde, chave) => { try { return JSON.parse(onde.getItem(chave)); } catch { return null; } };

export function lerPerfilLocal() {
	return {
		name: 'Anonimus', gender: 'neutro', interest: 'neutro',
		privado: localStorage.getItem('anonimus_privado') !== 'nao', // escolha feita na versão antiga
		...(ler(localStorage, CHAVE) || ler(sessionStorage, 'anonimus_my_data')),
		avatar: localStorage.getItem(CHAVE_FOTO) || ''
	};
}

export function guardarPerfilLocal({ avatar, ...resto }) {
	if (avatar) localStorage.setItem(CHAVE_FOTO, avatar);
	else localStorage.removeItem(CHAVE_FOTO);
	localStorage.setItem(CHAVE, JSON.stringify(resto));
}

// Ao sair da conta, o nome e a foto dela não ficam neste navegador.
export function esquecerNomeEFoto() {
	sessionStorage.removeItem('anonimus_my_data');
	guardarPerfilLocal({ ...lerPerfilLocal(), name: 'Anonimus', avatar: '' });
}
