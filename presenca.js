// presenca.js - Quem está com o site aberto; enquanto está, recebe pedidos e mensagens de amigos.
import { ref, get, set, onValue, onDisconnect, goOffline, goOnline } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { db, entrar, aoMudarUsuario } from "./firebase.js";
import { linkDaConversa } from "./contatos.js";
import { publicarChave, receberMensagens, aoMudarConversas, resumo } from "./mensageiro.js";
import { contarNovas, lerMensagem } from "./historico.js";

// Cada pessoa ocupa um lugar em usuarios_online, com o uid do login.
export async function ficarOnline() {
	await entrar();
	let soltar = () => {};
	let anterior = null;
	aoMudarUsuario(uid => {
		if (uid === anterior) return;
		soltar();
		soltar = () => {};
		// Trocou de conta: reconectar faz o servidor apagar o lugar da conta antiga.
		if (anterior) { goOffline(db); goOnline(db); }
		anterior = uid;
		if (uid) soltar = ocuparLugar(uid);
	});
}

function ocuparLugar(uid) {
	const lugar = ref(db, `usuarios_online/${uid}`);
	const limpezas = [];
	let ativo = true;
	let pedidos = 0;
	let confirmado = false; // só depois do aceite do servidor; senão uma negação viraria um laço
	let espera;

	async function colocar() {
		confirmado = false;
		clearTimeout(espera);
		try {
			// onDisconnect pede ao servidor para apagar o lugar se a aba fechar ou a rede cair.
			await onDisconnect(lugar).remove();
			if (!ativo) return;
			await publicarChave(uid); // antes de aparecer online, para já poder receber
			await set(lugar, true);
			confirmado = true;
		} catch {
			if (ativo) espera = setTimeout(colocar, 3000);
		}
	}

	limpezas.push(onValue(ref(db, '.info/connected'), snap => { if (snap.val() === true) colocar(); }));
	// Outra aba deste navegador usa o mesmo lugar e o apaga ao fechar: recoloca.
	limpezas.push(onValue(lugar, snap => { if (!snap.exists() && confirmado) colocar(); }, () => {}));
	const contar = async () => mostrarPendentes(pedidos, Object.values(await contarNovas(uid)).reduce((a, b) => a + b, 0));
	limpezas.push(onValue(ref(db, `pedidos/${uid}`), snap => { pedidos = snap.size; contar().catch(() => {}); }, () => {}));
	limpezas.push(receberMensagens(uid));
	limpezas.push(aoMudarConversas(m => {
		if (m.eu !== uid) return;
		contar().catch(() => {});
		if (m.tipo === 'nova' && m.de === 'outro') avisarMensagem(m).catch(erro => console.warn(erro));
	}));
	return () => {
		ativo = false;
		clearTimeout(espera);
		limpezas.forEach(f => f());
		mostrarPendentes(0, 0);
	};
}

export async function contarOnline(aoMudar) {
	await entrar();
	onValue(ref(db, 'usuarios_online'), snap => aoMudar(snap.size));
}

function mostrarPendentes(pedidos, novas) {
	const total = pedidos + novas;
	const partes = [];
	if (pedidos) partes.push(pedidos === 1 ? '1 pedido' : `${pedidos} pedidos`);
	if (novas) partes.push(novas === 1 ? '1 mensagem nova' : `${novas} mensagens novas`);
	document.querySelectorAll('[data-contatos]').forEach(link => {
		link.querySelector('.contador')?.remove();
		link.setAttribute('aria-label', ['Amigos', ...partes].join(', '));
		if (!total) return;
		const contador = document.createElement('span');
		contador.className = 'contador';
		contador.textContent = total > 9 ? '9+' : total;
		link.append(contador);
	});
}

let faixa = null;

// Aviso curto no topo, menos na própria conversa. A mensagem já está guardada.
async function avisarMensagem({ eu, outro, id }) {
	if (document.hidden || location.hash === `#amigo=${encodeURIComponent(outro)}`) return;
	const [mensagem, nome] = await Promise.all([
		lerMensagem(eu, outro, id),
		get(ref(db, `contatos/${eu}/${outro}/nome`)).then(s => s.val()).catch(() => null)
	]);
	if (!mensagem) return;
	faixa?.remove();
	const nova = faixa = document.createElement('a');
	nova.className = 'chegou';
	nova.href = linkDaConversa(outro);
	nova.setAttribute('role', 'status');
	const titulo = document.createElement('strong');
	titulo.textContent = nome || 'Um amigo';
	const texto = document.createElement('span');
	texto.textContent = resumo(mensagem);
	nova.append(titulo, texto);
	document.body.append(nova);
	setTimeout(() => nova.remove(), 5000);
}
