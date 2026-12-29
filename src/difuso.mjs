// Emparejamiento difuso de fragmentos de dirección (prefijo / sufijo).
//
// Las pistas suelen venir de un panel o de una captura de pantalla de baja
// resolución, donde caracteres parecidos se confunden (8/B, 0/O, l/1...).
// Se usa una distancia de edición ponderada (Levenshtein con transposición):
// confundir dos caracteres visualmente parecidos cuesta poco; uno distinto, 1.

export const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ES_BASE58 = new Set(BASE58);

// Grupos de caracteres que se confunden al leer una dirección en pantalla.
// Nota: base58 no usa 0, O, I ni l; si aparecen en una pista son, con
// seguridad, un error de lectura y se resuelven por estos grupos.
const GRUPOS_PARECIDOS = [
  '8B', '0OoDQ', '1lIi|j', '5Ss', '2Zz', '6Gb', '9gq', 'uvUV', 'mnr',
  'hbk', 'cCeo', 'xX', 'wW', 'kK', 'pP', 'yY', 'tf', 'ad',
];

const PARECIDOS = new Set();
for (const g of GRUPOS_PARECIDOS) {
  for (const a of g) for (const b of g) if (a !== b) PARECIDOS.add(a + b);
}

export const COSTES = { parecido: 0.25, mayuscula: 0.3, distinto: 1, insercion: 1, transposicion: 0.5 };

export function costeSustitucion(a, b) {
  if (a === b) return 0;
  if (PARECIDOS.has(a + b)) return COSTES.parecido;
  if (a.toLowerCase() === b.toLowerCase()) return COSTES.mayuscula;
  return COSTES.distinto;
}

export function esBase58(texto) {
  return typeof texto === 'string' && texto.length > 0 && [...texto].every((c) => ES_BASE58.has(c));
}

/** Dirección de Solana plausible: base58 de 32 a 44 caracteres. */
export function esDireccionValida(texto) {
  return esBase58(texto) && texto.length >= 32 && texto.length <= 44;
}

/**
 * Distancia de edición ponderada entre lo leído (`pista`) y lo real (`real`).
 * Devuelve la distancia y la lista de cambios (para explicar el resultado).
 */
export function distanciaPonderada(pista, real) {
  const n = pista.length, m = real.length;
  const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) d[i][0] = i * COSTES.insercion;
  for (let j = 0; j <= m; j++) d[0][j] = j * COSTES.insercion;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let v = Math.min(
        d[i - 1][j] + COSTES.insercion,
        d[i][j - 1] + COSTES.insercion,
        d[i - 1][j - 1] + costeSustitucion(pista[i - 1], real[j - 1]),
      );
      if (i > 1 && j > 1 && pista[i - 1] === real[j - 2] && pista[i - 2] === real[j - 1]) {
        v = Math.min(v, d[i - 2][j - 2] + COSTES.transposicion);
      }
      d[i][j] = v;
    }
  }
  // Reconstruye los cambios recorriendo la matriz hacia atrás.
  const cambios = [];
  let i = n, j = m;
  const cerca = (a, b) => Math.abs(a - b) < 1e-9;
  while (i > 0 || j > 0) {
    if (i > 1 && j > 1 && pista[i - 1] === real[j - 2] && pista[i - 2] === real[j - 1]
      && pista[i - 1] !== pista[i - 2] && cerca(d[i][j], d[i - 2][j - 2] + COSTES.transposicion)) {
      cambios.push(`${pista[i - 2]}${pista[i - 1]}→${real[j - 2]}${real[j - 1]}`);
      i -= 2; j -= 2;
    } else if (i > 0 && j > 0 && cerca(d[i][j], d[i - 1][j - 1] + costeSustitucion(pista[i - 1], real[j - 1]))) {
      if (pista[i - 1] !== real[j - 1]) cambios.push(`${pista[i - 1]}→${real[j - 1]}`);
      i--; j--;
    } else if (i > 0 && cerca(d[i][j], d[i - 1][j] + COSTES.insercion)) {
      cambios.push(`sobra ${pista[i - 1]}`);
      i--;
    } else {
      cambios.push(`falta ${real[j - 1]}`);
      j--;
    }
  }
  return { distancia: d[n][m], cambios: cambios.reverse() };
}

/** Similitud 0..1 entre lo leído y un fragmento real. */
export function similitud(pista, real) {
  if (!pista) return 0;
  const { distancia } = distanciaPonderada(pista, real);
  return Math.max(0, 1 - distancia / pista.length);
}

function mejorFragmento(direccion, pista, cortar) {
  const n = pista.length;
  let mejor = { puntaje: 0, fragmento: '', cambios: [] };
  // Se prueban largos n-1, n y n+1: el panel pudo cortar la dirección un
  // carácter antes o después de lo que creemos.
  for (const largo of [n, n - 1, n + 1]) {
    if (largo < 1 || largo > direccion.length) continue;
    const fragmento = cortar(direccion, largo);
    const { distancia, cambios } = distanciaPonderada(pista, fragmento);
    const puntaje = Math.max(0, 1 - distancia / n);
    if (puntaje > mejor.puntaje + 1e-9) mejor = { puntaje, fragmento, cambios };
  }
  return mejor;
}

export function coincidirPrefijo(direccion, pista) {
  return mejorFragmento(direccion, limpiar(pista), (d, l) => d.slice(0, l));
}

export function coincidirSufijo(direccion, pista) {
  return mejorFragmento(direccion, limpiar(pista), (d, l) => d.slice(-l));
}

const limpiar = (t) => String(t ?? '').replace(/\s+/g, '');

/**
 * Patrón de dirección: { prefijo?, sufijo? }. "4kQm…7vRe" o "4kQm...7vRe"
 * es un patrón conjunto (mismo panel, misma wallet).
 */
export function parsearPatron(texto) {
  const t = limpiar(texto);
  const partes = t.split(/…|\.{2,}/);
  if (partes.length === 2) {
    return { texto: t, prefijo: partes[0] || undefined, sufijo: partes[1] || undefined };
  }
  throw new Error(`Patrón "${texto}" no válido: use PREFIJO…SUFIJO o PREFIJO...SUFIJO`);
}

/** Evalúa un patrón contra una dirección: promedio de las partes presentes. */
export function evaluarPatron(direccion, patron) {
  const partes = [];
  if (patron.prefijo) partes.push({ parte: 'prefijo', pista: patron.prefijo, ...coincidirPrefijo(direccion, patron.prefijo) });
  if (patron.sufijo) partes.push({ parte: 'sufijo', pista: patron.sufijo, ...coincidirSufijo(direccion, patron.sufijo) });
  if (!partes.length) return { puntaje: 0, partes };
  const puntaje = partes.reduce((s, p) => s + p.puntaje, 0) / partes.length;
  return { puntaje, partes };
}

/** Mejor coincidencia de una dirección contra una lista de patrones. */
export function evaluarDireccion(direccion, patrones) {
  let mejor = null;
  for (const patron of patrones) {
    const r = evaluarPatron(direccion, patron);
    if (!mejor || r.puntaje > mejor.puntaje) mejor = { ...r, patron };
  }
  return mejor;
}

/** Direcciones de un universo que más se parecen a una leída mal. */
export function sugerirParecidas(direccion, universo, cuantas = 3) {
  return [...universo]
    .map((d) => ({ direccion: d, similitud: similitud(direccion, d) }))
    .filter((x) => x.similitud > 0.5)
    .sort((a, b) => b.similitud - a.similitud)
    .slice(0, cuantas);
}
