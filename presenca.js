// presenca.js - Quem está com o site aberto, pedidos de contato e chamados chegando.
import { ref, get, set, onValue, onDisconnect, goOffline, goOnline } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { db, entrar, aoMudarUsuario } from "./firebase.js";
import { recusarChamada, abrirConversa } from "./contatos.js";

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
	let confirmado = false; // só depois do aceite do servidor; senão uma negação viraria um laço
	let espera;

	async function colocar() {
		confirmado = false;
		clearTimeout(espera);
		try {
			// onDisconnect pede ao servidor para apagar o lugar se a aba fechar ou a rede cair.
			await onDisconnect(lugar).remove();
			if (!ativo) return;
			await set(lugar, true);
			confirmado = true;
		} catch {
			if (ativo) espera = setTimeout(colocar, 3000);
		}
	}

	limpezas.push(onValue(ref(db, '.info/connected'), snap => { if (snap.val() === true) colocar(); }));
	// Outra aba deste navegador usa o mesmo lugar e o apaga ao fechar: recoloca.
	limpezas.push(onValue(lugar, snap => { if (!snap.exists() && confirmado) colocar(); }, () => {}));
	for (const [no, mostrar] of [['pedidos', mostrarPendentes], ['chamados', mostrarChamada]]) {
		limpezas.push(onValue(ref(db, `${no}/${uid}`), snap => mostrar(snap.val() || {}), () => {}));
	}
	return () => {
		ativo = false;
		clearTimeout(espera);
		limpezas.forEach(f => f());
		mostrarPendentes({});
		mostrarChamada({});
	};
}

export async function contarOnline(aoMudar) {
	await entrar();
	onValue(ref(db, 'usuarios_online'), snap => aoMudar(snap.size));
}

function mostrarPendentes(pedidos) {
	const total = Object.keys(pedidos).length;
	document.querySelectorAll('[data-contatos]').forEach(link => {
		link.querySelector('.contador')?.remove();
		link.setAttribute('aria-label', total ? `Contatos, ${total} ${total === 1 ? 'pedido' : 'pedidos'}` : 'Contatos');
		if (!total) return;
		const contador = document.createElement('span');
		contador.className = 'contador';
		contador.textContent = total > 9 ? '9+' : total;
		link.append(contador);
	});
}

let faixa = null;

async function mostrarChamada(chamados) {
	const [uid, chamado] = Object.entries(chamados)[0] || [];
	if (faixa && faixa.dataset.sala === chamado?.sala) return;
	faixa?.remove();
	faixa = null;
	if (!uid) return;

	const nova = faixa = document.createElement('section');
	nova.className = 'chamada';
	nova.dataset.sala = chamado.sala;
	nova.setAttribute('role', 'alert'); // anuncia sem tirar o foco de quem está digitando
	const nome = (await get(ref(db, `contatos/${await entrar()}/${uid}/nome`)).catch(() => null))?.val() || 'Um contato';
	if (faixa !== nova) return; // a pessoa desistiu enquanto isso

	const titulo = document.createElement('strong');
	titulo.textContent = `${nome} quer conversar agora`;
	const acoes = document.createElement('div');
	for (const [rotulo, classe, acao] of [
		['Recusar', 'botao botao-suave', () => recusarChamada(uid, chamado.sala).catch(erro => console.error(erro))],
		['Atender', 'botao', () => abrirConversa(uid, nome, chamado.sala)]
	]) {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = classe;
		b.textContent = rotulo;
		b.addEventListener('click', acao);
		acoes.append(b);
	}
	nova.append(titulo, acoes);
	document.body.append(nova);
}
