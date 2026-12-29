// Lectura y normalización de las pistas que entrega el analista.

import { parsearPatron } from './difuso.mjs';

export const TOLERANCIA_POR_DEFECTO = 0.15;

/**
 * Monto aproximado en SOL. Formatos aceptados:
 *   "2.5±20%"  "2,5+-20%"  "2.5~20%"  "2.5"  (tolerancia por defecto 15 %)
 *   "2-3"      (rango: se toma el punto medio y la mitad del ancho)
 */
export function parsearMonto(texto) {
  if (texto === undefined || texto === null || texto === '') return null;
  const t = String(texto).trim().replace(/\s+/g, '').replace(/,/g, '.');
  let m = t.match(/^(\d+(?:\.\d+)?)(?:(?:±|\+-|\+\/-|~)(\d+(?:\.\d+)?)%?)?$/);
  if (m) {
    const valor = Number(m[1]);
    const tol = m[2] !== undefined ? Number(m[2]) / 100 : TOLERANCIA_POR_DEFECTO;
    if (valor <= 0) throw new Error(`Monto "${texto}": debe ser mayor que cero`);
    return { valor, tol, texto: String(texto) };
  }
  m = t.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const valor = (lo + hi) / 2;
    if (valor <= 0) throw new Error(`Monto "${texto}": debe ser mayor que cero`);
    return { valor, tol: (hi - lo) / 2 / valor, texto: String(texto) };
  }
  throw new Error(`Monto "${texto}" no válido: use por ejemplo 2.5±20%, 2.5+-20% o 2-3`);
}

/**
 * Fecha y hora a segundos Unix. Acepta "2026-06-15T14:02", "2026-06-15 14:02:30"
 * o con zona explícita ("...Z", "...-05:00"). Sin zona se usa `zona`.
 */
export function parsearFecha(texto, zona = '-05:00') {
  if (texto === undefined || texto === null || texto === '') return null;
  if (typeof texto === 'number') return texto;
  let t = String(texto).trim().replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t)) t += ':00';
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(t)) t += zona;
  const ms = Date.parse(t);
  if (Number.isNaN(ms)) throw new Error(`Fecha "${texto}" no válida: use AAAA-MM-DD HH:MM`);
  return Math.floor(ms / 1000);
}

/** Segundos Unix a "AAAA-MM-DD HH:MM:SS" en la zona indicada. */
export function formatearHora(t, zona = '-05:00') {
  const m = zona.match(/^([+-])(\d{2}):(\d{2})$/);
  const off = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60) : 0;
  return new Date((t + off) * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

const lista = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]).filter((x) => x !== '');

/** Construye el objeto de pistas a partir de las opciones del CLI o de un archivo de caso. */
export function construirPistas(o) {
  const zona = o.zona || '-05:00';
  const patrones = [
    ...lista(o.prefijo).map((p) => ({ texto: `${p}…`, prefijo: String(p).trim() })),
    ...lista(o.sufijo).map((s) => ({ texto: `…${s}`, sufijo: String(s).trim() })),
    ...lista(o.patron).map(parsearPatron),
  ];
  const pistas = {
    tokens: lista(o.token).map((x) => String(x).trim()),
    conocidas: lista(o.conocida).map((x) => String(x).trim()),
    desde: parsearFecha(o.desde, zona),
    hasta: parsearFecha(o.hasta, zona),
    zona,
    monto: parsearMonto(o.monto),
    recuperado: parsearMonto(o.recuperado),
    patrones,
  };
  if (pistas.desde !== null && pistas.hasta !== null && pistas.desde > pistas.hasta) {
    throw new Error('La ventana de tiempo está invertida: --desde es posterior a --hasta');
  }
  if (!pistas.tokens.length && !pistas.conocidas.length) {
    throw new Error('Se necesita al menos una pista de partida: --token <mint> o --conocida <wallet>');
  }
  return pistas;
}
