// Cálculo de las señales (hechos medibles) de una wallet candidata.
// Aquí no se decide nada: solo se mide. El puntaje vive en puntaje.mjs.

import { evaluarDireccion } from './difuso.mjs';

export function mediana(valores) {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  const k = Math.floor(v.length / 2);
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
}

/**
 * Resume las operaciones de una wallet por token:
 * primera compra, SOL invertido y SOL recuperado.
 */
export function resumirPorToken(operaciones) {
  const porToken = new Map();
  for (const op of operaciones) {
    if (!porToken.has(op.mint)) porToken.set(op.mint, { t: null, invertido: 0, recuperado: 0, compras: 0, ventas: 0, firma: null });
    const x = porToken.get(op.mint);
    if (op.lado === 'compra') {
      x.compras++;
      x.invertido += op.sol;
      if (x.t === null || op.t < x.t) { x.t = op.t; x.firma = op.firma; }
    } else if (op.lado === 'venta') {
      x.ventas++;
      x.recuperado += op.sol;
    }
  }
  // Solo cuentan los tokens que la wallet compró (no los que solo recibió o vendió).
  for (const [mint, x] of porToken) if (!x.compras) porToken.delete(mint);
  return porToken;
}

/**
 * Base de comparación: para cada token comprado por alguna wallet conocida,
 * la hora de la primera compra del grupo conocido.
 */
export function construirBase(operacionesPorConocida) {
  const base = new Map();
  for (const [wallet, ops] of operacionesPorConocida) {
    for (const [mint, x] of resumirPorToken(ops)) {
      const b = base.get(mint);
      if (!b) base.set(mint, { t: x.t, wallets: new Set([wallet]) });
      else { b.t = Math.min(b.t, x.t); b.wallets.add(wallet); }
    }
  }
  return base;
}

/**
 * @param {object} p
 * @param {string} p.wallet
 * @param {Array} p.operaciones       operaciones de la candidata
 * @param {Array} p.transferencias    transferencias de SOL de la candidata
 * @param {Map}   p.base              salida de construirBase (vacía si no hay conocidas)
 * @param {Set}   p.conocidas
 * @param {object} p.pistas
 */
export function calcularSenales({ wallet, operaciones, transferencias, base, conocidas, pistas }) {
  const porToken = resumirPorToken(operaciones);
  const tokens = [...porToken.keys()];
  const s = { wallet, compras: tokens.length };

  // 1. Coincidencia de tokens y 2. separación temporal con las conocidas.
  if (base.size) {
    const compartidos = tokens.filter((m) => base.has(m));
    s.coincidencia = { compartidos: compartidos.length, total: tokens.length, pct: tokens.length ? compartidos.length / tokens.length : 0 };
    const gaps = compartidos.map((m) => ({ mint: m, seg: Math.abs(porToken.get(m).t - base.get(m).t) }))
      .sort((a, b) => a.seg - b.seg);
    s.separacion = gaps.length ? { medianaSeg: mediana(gaps.map((g) => g.seg)), muestras: gaps.length, ejemplos: gaps.slice(0, 5) } : null;
  }

  // 3. Compras del/los token(s) objetivo (para la ventana y el monto).
  const objetivo = pistas.tokens.length ? pistas.tokens : tokens;
  s.objetivo = objetivo.filter((m) => porToken.has(m)).map((m) => ({ mint: m, ...porToken.get(m) }));

  // 4. Patrón de dirección visto en un panel o captura.
  if (pistas.patrones.length) s.direccion = evaluarDireccion(wallet, pistas.patrones);

  // 5. Vínculo directo de fondeo con una conocida (envía o recibe SOL).
  const vinculos = transferencias.filter((x) => (x.de === wallet && conocidas.has(x.a)) || (x.a === wallet && conocidas.has(x.de)));
  if (vinculos.length) s.vinculo = { transferencias: vinculos.length, sol: vinculos.reduce((a, x) => a + x.sol, 0), ejemplos: vinculos.slice(0, 3) };

  return s;
}
