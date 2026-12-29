// Genera el dataset SINTÉTICO de la demo. Todas las direcciones son inventadas
// (base58 aleatorio con semilla fija), así que el resultado es reproducible.
//
// Escenario (reproduce la estructura del caso real, no sus datos):
//   - Un operador con 5 wallets: 2 conocidas (K1, K2) y 3 ocultas (H1, H2, H3).
//     Las 5 compran ~88 % de los mismos tokens con segundos de diferencia.
//   - 70 compradores aleatorios (ruido), 22 de ellos compran el token objetivo
//     y 4 justo dentro de la ventana.
//   - Un "seguidor": entra a los mismos activos 1-3 minutos después
//     (correlación de mercado, no control común).
//   - Un "señuelo": termina igual que una de las pistas pero no tiene nada que ver.
//   - Un relé: recibe SOL de K1 y lo reenvía 1:1 a una contraparte exclusiva.
//   - Un exchange: fondea a K2 y a las ocultas, y a cientos de wallets más.
//
// Uso: node datos/generar-demo.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

function mulberry32(semilla) {
  let a = semilla;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20260615);
const U = (a, b) => a + (b - a) * rnd();
const I = (a, b) => Math.floor(U(a, b + 1));
const barajar = (arr) => { const v = [...arr]; for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const usadas = new Set();
function direccion(prefijo = '', sufijo = '', largo = 44) {
  let d;
  do {
    let cuerpo = '';
    for (let i = 0; i < largo - prefijo.length - sufijo.length; i++) cuerpo += B58[Math.floor(rnd() * 58)];
    d = prefijo + cuerpo + sufijo;
  } while (usadas.has(d));
  usadas.add(d);
  return d;
}

const hora = (s) => Math.floor(Date.parse(s) / 1000);
const INICIO = hora('2026-06-13T09:00:00-05:00');
const momento = () => INICIO + I(0, 2) * 86400 + I(0, 12 * 3600); // 3 días, 9:00 a 21:00
const L_OBJ = hora('2026-06-15T14:03:20-05:00');                    // compra del token objetivo

let nFirma = 0;
const firma = () => `demo-${String(++nFirma).padStart(6, '0')}`;
const operaciones = [], transferencias = [];
const comprar = (wallet, mint, t, sol) => operaciones.push({ firma: firma(), t, wallet, mint, lado: 'compra', sol: r4(sol), cantidad: Math.round(sol * U(2e5, 9e6)) });
const vender = (wallet, mint, t, sol) => operaciones.push({ firma: firma(), t, wallet, mint, lado: 'venta', sol: r4(sol), cantidad: 0 });
const transferir = (de, a, t, sol) => transferencias.push({ firma: firma(), t, de, a, sol: r4(sol) });

// --- Tokens ----------------------------------------------------------------
const tokens = {};
let nTok = 0;
const nuevoToken = (simbolo) => { const m = direccion(); tokens[m] = { simbolo: simbolo || `TKN-${String(++nTok).padStart(3, '0')}` }; return m; };
const OBJ = nuevoToken('TKN-OBJ');
const tokensOperador = Array.from({ length: 40 }, () => ({ mint: nuevoToken(), t: momento() }));
const tokensRuido = Array.from({ length: 120 }, () => ({ mint: nuevoToken(), t: momento() }));

// --- Wallets ---------------------------------------------------------------
const K1 = direccion(), K2 = direccion();
const H1 = direccion('', '8mQz');   // el panel mostró "…BmQz"  (8 leído como B)
const H2 = direccion('', 'Kx1o');   // el panel mostró "…Kxlo"  (1 leído como l)
const H3 = direccion('4kQn', '7vRe'); // el panel mostró "4kQm…7vRe" (n leído como m)
const SEGUIDOR = direccion();
const SENUELO = direccion('', '7vRe'); // mismo final que H3, comportamiento ajeno
const RELE = direccion(), DESTINO_RELE = direccion();
const EXCHANGE = direccion();
const RUIDO = Array.from({ length: 70 }, () => direccion());

// --- Operador: 5 wallets coordinadas ---------------------------------------
const OPERADOR = [K1, K2, H1, H2, H3];
for (const { mint, t } of tokensOperador) {
  const tamano = U(1, 4);
  // Cada wallet entra al ~88 % de los tokens; al menos una conocida entra siempre.
  const entran = OPERADOR.filter(() => rnd() <= 0.88);
  if (!entran.includes(K1) && !entran.includes(K2)) entran.push(K1);
  for (const w of entran) {
    const tc = t + I(2, 14);
    const sol = tamano * U(0.8, 1.2);
    comprar(w, mint, tc, sol);
    vender(w, mint, tc + I(300, 10800), sol * U(0.3, 2.5));
  }
}
// Token objetivo: las 5 compran en segundos, entre 2,2 y 2,9 SOL.
for (const [w, off, sol] of [[K1, 0, 2.5], [K2, 3, 2.4], [H1, 5, 2.6], [H2, 2, 2.2], [H3, 7, 2.9]]) {
  comprar(w, OBJ, L_OBJ + off, sol);
  vender(w, OBJ, L_OBJ + off + I(900, 2400), sol * U(1.2, 1.8));
}
// Cada wallet del operador compra además algunos tokens propios.
for (const w of OPERADOR) {
  for (let i = 0; i < 6; i++) { const m = nuevoToken(); comprar(w, m, momento(), U(0.5, 3)); }
}

// --- Ruido -----------------------------------------------------------------
for (const w of RUIDO) {
  const vistos = new Set();
  const n = I(4, 18);
  for (let i = 0; i < n; i++) {
    const delOperador = rnd() < 0.3;
    const tk = delOperador ? tokensOperador[I(0, 39)] : tokensRuido[I(0, 119)];
    if (vistos.has(tk.mint)) continue;
    vistos.add(tk.mint);
    const t = delOperador ? tk.t + I(-3 * 3600, 8 * 3600) : tk.t + I(0, 6 * 3600);
    const sol = U(0.1, 5);
    comprar(w, tk.mint, t, sol);
    if (rnd() < 0.6) vender(w, tk.mint, t + I(120, 20000), sol * U(0.2, 3));
  }
}
const ruidoObjetivo = barajar(RUIDO).slice(0, 22);
ruidoObjetivo.forEach((w, i) => {
  const t = i < 4 ? L_OBJ + I(-80, 160) : L_OBJ + I(-40 * 60, 40 * 60); // 4 dentro de la ventana
  comprar(w, OBJ, t, U(0.2, 6));
});

// --- Seguidor: mismos activos, 45 s a 3 min después --------------------------
for (const { mint, t } of tokensOperador) if (rnd() < 0.6) comprar(SEGUIDOR, mint, t + I(45, 200), U(1, 3));
for (let i = 0; i < 8; i++) { const tk = tokensRuido[I(0, 119)]; comprar(SEGUIDOR, tk.mint, tk.t + I(0, 3600), U(0.5, 2)); }
comprar(SEGUIDOR, OBJ, L_OBJ + 70, 2.3);

// --- Señuelo: termina como H3, compra el objetivo en la ventana, nada más en común
for (let i = 0; i < 5; i++) { const tk = tokensRuido[I(0, 119)]; comprar(SENUELO, tk.mint, tk.t + I(0, 3600), U(0.5, 3)); }
comprar(SENUELO, OBJ, L_OBJ + 30, 2.5);

// --- Relé: reenvía 1:1 lo que le manda K1 a una contraparte exclusiva --------
for (const sol of [3, 5.5, 2, 8]) {
  const t = momento();
  transferir(K1, RELE, t, sol);
  transferir(RELE, DESTINO_RELE, t + I(2, 6), sol - 0.000005);
}

// --- Exchange: fondea al operador y a cientos de wallets más -----------------
transferir(EXCHANGE, K2, momento(), 40);
transferir(EXCHANGE, K2, momento(), 25);
transferir(EXCHANGE, H1, momento(), 30);
transferir(EXCHANGE, H2, momento(), 20);
transferir(EXCHANGE, H3, momento(), 35);
for (let i = 0; i < 160; i++) transferir(EXCHANGE, direccion(), momento(), U(1, 50));
for (let i = 0; i < 120; i++) transferir(direccion(), EXCHANGE, momento(), U(5, 80));

// --- Vínculo directo de fondeo: K2 -> H2 --------------------------------------
transferir(K2, H2, momento(), 10);

operaciones.sort((a, b) => a.t - b.t);
transferencias.sort((a, b) => a.t - b.t);

const dataset = {
  descripcion: 'dataset sintético de la demo (direcciones inventadas)',
  tokens,
  operaciones,
  transferencias,
};
const caso = {
  titulo: 'Demo sintética: un operador con 5 wallets',
  dataset: 'demo.json',
  nombre: 'demo-atribucion',
  token: [OBJ],
  conocida: [K1, K2],
  desde: '2026-06-15 14:02',
  hasta: '2026-06-15 14:06',
  zona: '-05:00',
  monto: '2.5±20%',
  sufijo: ['BmQz', 'Kxlo'],
  patron: ['4kQm…7vRe'],
};
// La "verdad" solo la usan los tests; el motor nunca la lee.
const verdad = { conocidas: [K1, K2], ocultas: [H1, H2, H3], seguidor: SEGUIDOR, senuelo: SENUELO, rele: RELE, exchange: EXCHANGE };

fs.writeFileSync(path.join(DIR, 'demo.json'), JSON.stringify(dataset));
fs.writeFileSync(path.join(DIR, 'caso-demo.json'), JSON.stringify(caso, null, 2) + '\n');
fs.writeFileSync(path.join(DIR, 'demo-verdad.json'), JSON.stringify(verdad, null, 2) + '\n');
console.log(`demo.json: ${operaciones.length} operaciones, ${transferencias.length} transferencias, ${Object.keys(tokens).length} tokens`);
console.log('caso-demo.json y demo-verdad.json escritos');
