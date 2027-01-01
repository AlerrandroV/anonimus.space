// avatar.js - Desenha o avatar em SVG (200x200). Tudo é gerado aqui, sem imagens externas.
// Para criar uma opção nova, acrescente uma entrada na lista da parte: ela aparece no editor.
// Todos os rostos têm o mesmo topo e a mesma largura nas têmporas (x de 62 a 138, topo em y 44),
// por isso qualquer cabelo, óculos ou chapéu encaixa em qualquer rosto.

// ---------- Cores ----------
// Cada cor são duas barras de 0 a 100: a (posição no degradê) e b (ajuste).
const DEGRADES = {
	pele: ['#ffe3d3', '#f6c9a8', '#e3a67c', '#c68455', '#9c6139', '#70432a', '#432619'],
	cabelo: ['#15100f', '#3d2419', '#6e4023', '#a3632c', '#d9a441', '#ecd28b', '#c8501e', '#b3202c', '#e0408a', '#8a45c9', '#2f6fe0', '#23a67a', '#a9a6ad', '#f1eff2'],
	olhos: ['#2a1710', '#5a3419', '#8d5a22', '#a8862f', '#6b8f3c', '#2f8f6b', '#2f8fb5', '#2f63c9', '#7a5bc4', '#8b919c'],
	livre: ['#e11d48', '#f0642f', '#f2b632', '#7fb53a', '#1f9d74', '#1ca3c4', '#2563eb', '#6d4bd8', '#b845c4', '#e0568f', '#8d8790']
};

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex = c => `#${c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const misturar = (x, y, t) => hex(rgb(x).map((v, i) => v + (rgb(y)[i] - v) * t));

export function cor(tipo, { a, b }) {
	const lista = DEGRADES[tipo];
	const pos = a / 100 * (lista.length - 1);
	const i = Math.min(Math.floor(pos), lista.length - 2);
	const base = misturar(lista[i], lista[i + 1], pos - i);
	const t = Math.abs(b - 50) / 50;
	if (tipo === 'pele') return misturar(base, b < 50 ? '#e8596a' : '#dba53a', t * .3);
	return b < 50 ? misturar(base, '#ffffff', t * .7) : misturar(base, '#0d070a', t * .65);
}

const escura = (c, t = .22) => misturar(c, '#2a0a12', t);
const clara = (c, t = .2) => misturar(c, '#ffffff', t);
const TINTA = '#2a1418';

// ---------- Partes ----------
const traco = (d, c, w = 3, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const forma = (d, c, extra = '') => `<path d="${d}" fill="${c}" ${extra}/>`;
const bola = (x, y, r, c, ry = r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${c}"/>`;
const espelho = s => `${s}<g transform="matrix(-1 0 0 1 200 0)">${s}</g>`; // repete do outro lado
const nada = () => '';

const TOPO = 'M62 90C62 60 78 44 100 44C122 44 138 60 138 90';
const ROSTOS = [
	['Oval', `${TOPO}C138 116 120 145 100 145C80 145 62 116 62 90Z`],
	['Redondo', `${TOPO}C140 120 124 140 100 140C76 140 60 120 62 90Z`],
	['Quadrado', `${TOPO}L137 114C136 130 124 142 110 142L90 142C76 142 64 130 63 114Z`],
	['Coração', `${TOPO}C138 108 120 128 109 141Q100 149 91 141C80 128 62 108 62 90Z`],
	['Comprido', `${TOPO}L137 116C135 138 118 152 100 152C82 152 65 138 63 116Z`],
	['Angular', `${TOPO}L135 116L114 143Q100 149 86 143L65 116Z`]
];

const iris = (c, x, y, r = 6) => bola(x, y, r, c) + bola(x, y, r * .5, '#160b0d') + bola(x + 2, y - 2, r * .28, '#fff');
const OLHOS = [
	['Redondos', c => espelho(bola(82, 95, 10, '#fff')) + iris(c, 82, 95) + iris(c, 118, 95)],
	['Amendoados', c => espelho(forma('M71 97Q81 84 93 96Q82 105 71 97Z', '#fff') + traco('M71 97Q81 84 93 96', TINTA, 2.6)) + iris(c, 82, 95, 5.4) + iris(c, 118, 95, 5.4)],
	['Puxados', c => espelho(forma('M71 94Q84 87 93 98Q80 101 71 94Z', '#fff') + traco('M70 93Q84 86 93 98', TINTA, 3)) + iris(c, 83, 95, 4.4) + iris(c, 117, 95, 4.4)],
	['Com cílios', c => espelho(bola(82, 96, 10.5, '#fff') + traco('M71 95C72 82 92 82 93 95M72 90L66 86M76 86L72 80', TINTA, 2.8)) + iris(c, 82, 96, 6.6) + iris(c, 118, 96, 6.6)],
	['Sonolentos', (c, p) => espelho(bola(82, 96, 10, '#fff')) + iris(c, 82, 97) + iris(c, 118, 97) + espelho(forma('M70 84H94V95H70Z', p) + traco('M71 95H93', TINTA, 2.8))],
	['Pequenos', c => espelho(bola(82, 95, 5.5, c) + bola(82, 95, 3, '#160b0d')) + bola(84, 93, 1.5, '#fff') + bola(120, 93, 1.5, '#fff')],
	['Sorrindo', () => espelho(traco('M73 98Q82 87 91 98', TINTA, 3.6))],
	['Fechados', () => espelho(traco('M73 94Q82 103 91 94', TINTA, 3.4))],
	['Piscando', c => bola(82, 95, 10, '#fff') + iris(c, 82, 95) + traco('M109 97Q118 88 127 97', TINTA, 3.6)]
];

const SOBRANCELHAS = [
	['Naturais', c => espelho(traco('M72 80Q81 75 91 79', c, 4))],
	['Retas', c => espelho(traco('M72 79H91', c, 4.4))],
	['Arqueadas', c => espelho(traco('M71 81Q78 71 92 79', c, 3.2))],
	['Grossas', c => espelho(forma('M70 82Q78 70 93 76L92 82Q80 78 70 82Z', c))],
	['Bravas', c => espelho(traco('M72 75L91 82', c, 4.6))],
	['Preocupadas', c => espelho(traco('M71 82Q82 80 91 74', c, 3.8))],
	['Sem', nada]
];

const NARIZES = [
	['Curvo', c => traco('M101 98Q108 110 97 111', c)],
	['Botão', c => traco('M94 109Q100 114 106 109', c)],
	['Largo', c => traco('M90 108Q92 113 97 111Q100 114 103 111Q108 113 110 108', c)],
	['Reto', c => traco('M102 94L107 110L97 111', c)],
	['Redondo', c => bola(100, 108, 7, c, 5.5)],
	['Mínimo', c => bola(97, 109, 1.5, c) + bola(103, 109, 1.5, c)]
];

const BOCAS = [
	['Sorriso', () => traco('M88 122Q100 133 112 122', TINTA, 3.4)],
	['Aberta', () => forma('M86 120H114Q112 136 100 136Q88 136 86 120Z', '#6b1426') + forma('M88 120H112L111 125H89Z', '#fff') + bola(100, 133, 6, '#ef6a7f', 3)],
	['Dentes', () => forma('M87 120Q100 124 113 120Q110 132 100 132Q90 132 87 120Z', '#fff', `stroke="${TINTA}" stroke-width="2.6" stroke-linejoin="round"`)],
	['Neutra', () => traco('M91 125H109', TINTA, 3.4)],
	['De lado', () => traco('M90 126Q103 129 111 120', TINTA, 3.4)],
	['Lábios', p => forma('M87 124Q94 117 100 120Q106 117 113 124Q100 127 87 124Z', misturar(p, '#b3123c', .62)) + forma('M87 124Q100 127 113 124Q107 133 100 133Q93 133 87 124Z', misturar(p, '#d92a55', .6))],
	['Surpresa', () => bola(100, 126, 5.5, '#6b1426', 6.5)],
	['Língua', () => traco('M88 121Q100 130 112 121', TINTA, 3.4) + forma('M97 126H108V131Q108 137 102.5 137Q97 137 97 131Z', '#ef6a7f')],
	['Triste', () => traco('M89 128Q100 119 111 128', TINTA, 3.4)]
];

const DETALHES = [
	['Nenhum', nada],
	['Bochechas', () => espelho(`<ellipse cx="74" cy="110" rx="8" ry="5" fill="#f0476a" opacity=".38"/>`)],
	['Sardas', p => espelho([[72, 107], [77, 110], [82, 107], [75, 113], [87, 110]].map(([x, y]) => bola(x, y, 1.3, escura(p, .4))).join(''))],
	['Pinta', () => bola(113, 115, 1.8, '#3b1d17')],
	['Cicatriz', p => traco('M122 103L130 115M121 109L128 106M124 114L131 110', escura(p, .38), 2)],
	['Olheiras', p => espelho(traco('M74 107Q82 111 90 107', escura(p, .28), 2.4))]
];

// Pelos do rosto ficam recortados pelo formato do rosto; o furo deixa a boca aparecer.
const BARBA = 'M56 98Q66 106 72 113Q84 111 92 113Q100 110 108 113Q116 111 128 113Q134 106 144 98V160H56Z';
const FURO = 'M84 119Q100 115 116 119Q115 138 100 138Q85 138 84 119Z';
const PELOS = [
	['Sem', nada],
	['Por fazer', c => `<path d="${BARBA}${FURO}" fill="${c}" fill-rule="evenodd" opacity=".26"/>`],
	['Bigode', c => forma('M100 113Q91 110 84 120Q92 121 100 117Q108 121 116 120Q109 110 100 113Z', c)],
	['Bigodão', c => forma('M100 113Q90 108 82 117Q77 123 72 118Q76 129 86 126Q95 123 100 118Q105 123 114 126Q124 129 128 118Q123 123 118 117Q110 108 100 113Z', c)],
	['Cavanhaque', c => forma('M90 137Q100 133 110 137V160H90Z', c)],
	['Barba', c => `<path d="${BARBA}${FURO}" fill="${c}" fill-rule="evenodd"/>`],
	['Barba longa', c => `<path d="${BARBA}${FURO}" fill="${c}" fill-rule="evenodd"/>`, c => forma('M64 112C64 150 82 176 100 178C118 176 136 150 136 112Z', c)]
];

// frente: por cima do rosto. tras: atrás da cabeça e do pescoço.
const RAIZ = 'M59 92C55 54 76 36 100 36C124 36 145 54 141 92L136 90';
const CABELOS = [
	['Careca', nada],
	['Raspado', c => `<path d="M61 86C60 56 78 42 100 42C122 42 140 56 139 86Q134 70 124 66Q100 60 76 66Q66 70 61 86Z" fill="${c}" opacity=".72"/>`],
	['Curto', c => forma(`${RAIZ}Q136 74 126 67Q104 72 80 64Q66 72 64 90Z`, c)],
	['Topete', c => forma('M60 90C56 66 62 54 70 48C68 32 92 22 112 27C132 28 146 48 140 90L136 88Q136 72 128 65Q104 68 78 62Q66 72 64 88Z', c) + traco('M80 52Q94 36 116 39', clara(c, .16), 3)],
	['Franja', c => forma('M58 98C53 54 74 34 100 34C126 34 147 54 142 98L136 96L134 76Q118 82 100 76Q82 82 66 76L64 96Z', c) + traco('M84 48Q80 62 83 74M114 46Q119 60 116 75', escura(c, .2), 2.4)],
	['Cacheado', c => [[64, 84, 11], [62, 68, 13], [70, 52, 14], [86, 42, 14], [104, 39, 14], [121, 46, 14], [134, 58, 13], [138, 74, 12], [137, 87, 9], [80, 60, 12], [98, 56, 13], [116, 60, 12]].map(([x, y, r]) => bola(x, y, r, c)).join('') + traco('M76 50q6 -7 12 0M98 44q7 -6 12 1M118 54q6 -4 10 3M68 70q4 -7 10 -3', clara(c, .2), 2.6)],
	['Black power', c => forma('M64 92Q62 72 76 65Q100 56 124 65Q138 72 136 92L150 92Q148 36 100 34Q52 36 50 92Z', c), c => bola(100, 68, 58, c, 54)],
	['Liso longo', c => forma('M58 104C52 54 74 34 100 34C126 34 148 54 142 104L136 100C136 82 124 74 104 56C92 74 66 80 64 100Z', c), c => forma('M56 84C52 44 76 33 100 33C124 33 148 44 144 84L150 168Q126 176 100 172Q74 176 50 168Z', escura(c, .16))],
	['Ondulado', c => forma('M58 104C50 52 74 33 100 33C126 33 150 52 142 104L136 98C138 82 126 72 86 54C84 72 66 78 64 98Z', c) + traco('M92 46Q118 50 132 72', clara(c, .16), 3), c => forma('M56 78C46 92 56 104 48 118C40 134 54 142 48 158Q70 176 100 168Q130 176 152 158C146 142 160 134 152 118C144 104 154 92 144 78C140 44 124 33 100 33C76 33 60 44 56 78Z', escura(c, .16))],
	['Chanel', c => forma('M57 102C52 54 74 34 100 34C126 34 148 54 143 102L136 98L134 78Q108 76 92 56Q84 74 66 80L64 98Z', c), c => forma('M55 86C52 44 76 33 100 33C124 33 148 44 145 86L148 134Q140 140 126 138H74Q60 140 52 134Z', escura(c, .16))],
	['Coque', c => forma(`${RAIZ}Q134 72 122 64Q100 56 78 64Q66 72 64 90Z`, c) + traco('M80 62Q84 48 94 42M120 62Q116 48 106 42', escura(c, .2), 2.2), c => bola(100, 27, 19, c, 17)],
	['Rabo de cavalo', c => forma(`${RAIZ}Q136 74 126 66Q102 64 88 54Q78 68 64 74L64 90Z`, c), c => forma('M118 40C150 24 172 52 162 88C158 108 166 120 156 138C140 128 146 104 142 88C140 70 132 58 118 54Z', escura(c, .14))],
	['Tranças', c => forma(`${RAIZ}Q134 74 102 54Q66 74 64 90Z`, c) + traco('M100 37V54', escura(c, .3), 2), c => espelho([100, 116, 132, 148].map((y, i) => bola(52 - i * .5, y, 10 - i * .8, i % 2 ? escura(c, .16) : c, 10)).join('') + forma('M56 78Q48 88 46 100H64V78Z', c))],
	['Dreads', c => forma(`${RAIZ}Q134 72 122 66Q100 62 78 66Q66 72 64 90Z`, c) + traco('M82 42Q72 52 70 68M100 38V62M118 42Q128 52 130 68', escura(c, .28), 2.4), c => espelho(traco('M66 60Q52 84 54 136M64 66Q42 92 44 124M72 60Q62 100 66 146', c, 10) + traco('M54 92V126M45 104V120', escura(c, .26), 2))],
	['Moicano', c => `<path d="M61 86C60 56 78 42 100 42C122 42 140 56 139 86Q134 70 124 66Q100 60 76 66Q66 70 61 86Z" fill="${c}" opacity=".3"/>` + forma('M86 66Q82 30 92 14L97 22L103 10L106 22L113 16Q118 34 114 66Q100 60 86 66Z', c)]
];

const lente = (d, c) => `<path d="${d}" fill="${c}" stroke="#1d1216" stroke-width="3.4" stroke-linejoin="round"/>`;
const HASTES = traco('M94 94Q100 90 106 94', '#1d1216', 3.4) + espelho(traco('M68 92L61 90', '#1d1216', 3.4));
const OCULOS = [
	['Sem', nada],
	['Redondos', () => espelho(lente('M67 95a14 14 0 1 0 28 0a14 14 0 1 0 -28 0Z', 'rgb(255 255 255 / .16)')) + HASTES],
	['Quadrados', () => espelho(lente('M70 84H91Q95 84 95 88V101Q95 106 90 106H73Q67 106 67 101V88Q67 84 70 84Z', 'rgb(255 255 255 / .16)')) + HASTES],
	['Gatinho', () => espelho(lente('M62 81Q78 84 94 87Q97 106 82 107Q69 107 67 94Z', 'rgb(255 255 255 / .16)')) + traco('M94 92Q100 89 106 92', '#1d1216', 3.4)],
	['Escuros', () => espelho(lente('M67 86H95Q96 108 82 108Q67 108 67 86Z', '#241a20') + traco('M73 92L79 90', '#8a7b84', 2.6)) + HASTES],
	['Coração', () => espelho(lente('M81 108C62 96 66 82 75 83Q80 84 81 89Q82 84 88 83C97 82 100 96 81 108Z', '#f0476a')) + traco('M94 92Q100 89 106 92', '#1d1216', 3.4)]
];

const EXTRAS = [
	['Nenhum', nada],
	['Boné', c => forma('M58 74C56 44 76 30 100 30C124 30 144 44 142 74Q100 62 58 74Z', c) + forma('M60 72Q100 56 150 70Q164 76 160 81Q120 68 60 76Z', escura(c, .28)) + bola(100, 31, 4, escura(c, .28), 3)],
	['Gorro', c => forma('M60 66C58 36 78 24 100 24C122 24 142 36 140 66Z', c) + `<rect x="55" y="58" width="90" height="17" rx="8" fill="${escura(c, .2)}"/>` + bola(100, 22, 10, clara(c, .35))],
	['Laço', c => forma('M122 48Q104 32 106 52Q106 66 122 54Q142 70 142 54Q144 34 122 48Z', c) + bola(123, 51, 5, escura(c, .25))],
	['Tiara', c => traco('M62 72C66 50 80 41 100 41C120 41 134 50 138 72', c, 8)],
	['Flor', c => [[0, -8], [7.6, -2.5], [4.7, 6.5], [-4.7, 6.5], [-7.6, -2.5]].map(([x, y]) => bola(134 + x, 62 + y, 6.5, c)).join('') + bola(134, 62, 5, '#f7cf4a')],
	['Fones', c => traco('M58 92C54 50 74 31 100 31C126 31 146 50 142 92', '#2b2227', 6) + espelho(`<rect x="48" y="82" width="15" height="28" rx="7" fill="${c}"/>`)],
	['Brincos', c => espelho(`<circle cx="57" cy="113" r="5.5" fill="none" stroke="${c}" stroke-width="3"/>`)]
];
const CHAPEUS = [1, 2]; // amassam o cabelo por baixo

const OMBROS = 'M28 204C28 172 56 162 82 160Q100 172 118 160C144 162 172 172 172 204Z';
const ROUPAS = [
	['Camiseta', c => forma(OMBROS, c) + traco('M81 161Q100 175 119 161', escura(c, .25), 4)],
	['Gola V', (c, p) => forma(OMBROS, c) + forma('M82 159L100 184L118 159Q100 168 82 159Z', p) + traco('M81 160L100 185L119 160', escura(c, .25), 4)],
	['Moletom', c => forma(OMBROS, c) + forma('M70 164Q72 148 84 152Q100 172 116 152Q128 148 130 164Q116 184 100 184Q84 184 70 164Z', escura(c, .2)) + traco('M92 182V196M108 182V196', '#fff', 3)],
	['Camisa', c => forma(OMBROS, c) + forma('M82 156L100 172L90 186L74 164Z', clara(c, .35)) + forma('M118 156L100 172L110 186L126 164Z', clara(c, .35)) + traco('M100 174V204', escura(c, .25), 2.4) + bola(104, 190, 1.8, escura(c, .4))],
	['Regata', (c, p) => forma(OMBROS, p) + forma('M62 204C66 190 66 178 66 163L78 161Q82 184 100 184Q118 184 122 161L134 163C134 178 134 190 138 204Z', c)],
	['Jaqueta', c => forma(OMBROS, '#f4eff0') + forma('M28 204C28 172 56 162 80 160L92 204Z', c) + forma('M172 204C172 172 144 162 120 160L108 204Z', c) + traco('M80 160L92 204M120 160L108 204', escura(c, .3), 4)]
];

// Ordem das abas no editor. cor: [campo, degradê, nome da 1ª barra, nome da 2ª barra]
const CLARO = 'Mais clara ou mais escura';
export const PARTES = [
	{ id: 'rosto', nome: 'Rosto', opcoes: ROSTOS, cor: ['pele', 'pele', 'Tom da pele', 'Mais rosada ou mais dourada'] },
	{ id: 'cabelo', nome: 'Cabelo', opcoes: CABELOS, cor: ['corCabelo', 'cabelo', 'Cor do cabelo', CLARO] },
	{ id: 'olhos', nome: 'Olhos', opcoes: OLHOS, cor: ['corOlhos', 'olhos', 'Cor dos olhos', CLARO] },
	{ id: 'sobrancelhas', nome: 'Sobrancelhas', opcoes: SOBRANCELHAS, cor: ['corPelos', 'cabelo', 'Cor da sobrancelha e da barba', CLARO] },
	{ id: 'nariz', nome: 'Nariz', opcoes: NARIZES },
	{ id: 'boca', nome: 'Boca', opcoes: BOCAS },
	{ id: 'pelos', nome: 'Barba', opcoes: PELOS, cor: ['corPelos', 'cabelo', 'Cor da sobrancelha e da barba', CLARO] },
	{ id: 'detalhe', nome: 'Detalhes', opcoes: DETALHES },
	{ id: 'oculos', nome: 'Óculos', opcoes: OCULOS },
	{ id: 'extra', nome: 'Acessórios', opcoes: EXTRAS, cor: ['corExtra', 'livre', 'Cor do acessório', CLARO] },
	{ id: 'roupa', nome: 'Roupa', opcoes: ROUPAS, cor: ['corRoupa', 'livre', 'Cor da roupa', CLARO] },
	{ id: 'fundo', nome: 'Fundo', opcoes: null, cor: ['corFundo', 'livre', 'Cor do fundo', CLARO] }
];

const sorteio = n => Math.floor(Math.random() * n);

export function aleatorio() {
	const av = {};
	for (const { id, opcoes } of PARTES) if (opcoes) av[id] = sorteio(opcoes.length);
	// Sem exagero: barba, óculos, detalhes e acessórios aparecem às vezes.
	for (const id of ['pelos', 'detalhe', 'oculos', 'extra']) if (Math.random() < .6) av[id] = 0;
	const natural = { a: sorteio(44), b: 35 + sorteio(30) };
	Object.assign(av, {
		pele: { a: sorteio(101), b: 30 + sorteio(41) },
		corCabelo: Math.random() < .7 ? natural : { a: sorteio(101), b: 50 },
		corOlhos: { a: sorteio(101), b: 50 },
		corExtra: { a: sorteio(101), b: 30 + sorteio(40) },
		corRoupa: { a: sorteio(101), b: 20 + sorteio(60) },
		corFundo: { a: sorteio(101), b: 10 + sorteio(25) }
	});
	av.corPelos = { ...av.corCabelo };
	av.pelosIguais = true; // sobrancelha e barba seguem o cabelo
	return av;
}

// Completa e corrige o que veio salvo, para uma versão antiga nunca quebrar o desenho.
export function normalizar(av) {
	const base = aleatorio();
	if (!av || typeof av !== 'object') return base;
	const barra = v => Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 50;
	for (const { id, opcoes, cor: c } of PARTES) {
		if (opcoes && Number.isInteger(av[id]) && opcoes[av[id]]) base[id] = av[id];
		if (c && av[c[0]] && typeof av[c[0]] === 'object') base[c[0]] = { a: barra(av[c[0]].a), b: barra(av[c[0]].b) };
	}
	base.pelosIguais = av.pelosIguais !== false;
	return base;
}

let serie = 0; // ids únicos: vários avatares na mesma página

export function desenhar(av) {
	const id = `av${++serie}`;
	const pele = cor('pele', av.pele);
	const cabelo = cor('cabelo', av.corCabelo);
	const pelos = cor('cabelo', av.pelosIguais ? av.corCabelo : av.corPelos);
	const extra = cor('livre', av.corExtra);
	const [, rosto] = ROSTOS[av.rosto];
	const [, frente, tras = nada] = CABELOS[av.cabelo];
	const [, barba, barbaLonga = nada] = PELOS[av.pelos];
	const chapeu = CHAPEUS.includes(av.extra) ? `clip-path="url(#${id}c)"` : '';

	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 10 176 176" width="320" height="320">
<defs><clipPath id="${id}r"><path d="${rosto}"/></clipPath><clipPath id="${id}c"><path d="M0 66H200V200H0Z"/></clipPath></defs>
<rect width="200" height="200" fill="${cor('livre', av.corFundo)}"/>
<g transform="translate(0 6)">
<g ${chapeu}>${tras(cabelo)}</g>
${forma('M84 128H116V160Q100 176 84 160Z', pele)}${forma('M84 138Q100 156 116 138V148Q100 162 84 148Z', escura(pele, .2))}
${ROUPAS[av.roupa][1](cor('livre', av.corRoupa), pele)}
${espelho(bola(60, 98, 8, pele, 11) + traco('M58 93Q62 97 59 103', escura(pele), 2.2))}
${barbaLonga(pelos)}
${forma(rosto, pele)}
<g clip-path="url(#${id}r)">${barba(pelos)}</g>
${DETALHES[av.detalhe][1](pele)}
${NARIZES[av.nariz][1](escura(pele, .3))}
${BOCAS[av.boca][1](pele)}
${OLHOS[av.olhos][1](cor('olhos', av.corOlhos), pele)}
${SOBRANCELHAS[av.sobrancelhas][1](pelos)}
<g ${chapeu}>${frente(cabelo)}</g>
${OCULOS[av.oculos][1]()}
${EXTRAS[av.extra][1](extra)}
</g></svg>`;
}

// Vira JPEG, o mesmo formato da foto de perfil: quem recebe não precisa saber que é avatar.
export function paraImagem(av, lado = 320) {
	return new Promise((ok, falha) => {
		const img = new Image();
		img.onload = () => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = lado;
			canvas.getContext('2d').drawImage(img, 0, 0, lado, lado);
			ok(canvas.toDataURL('image/jpeg', 0.9));
		};
		img.onerror = () => falha(new Error('Falha ao desenhar o avatar'));
		img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(desenhar(av))}`;
	});
}
