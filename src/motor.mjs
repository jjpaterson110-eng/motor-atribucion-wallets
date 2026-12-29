// Motor de atribución: orquesta el método validado.
//
//  1. Verificar on-chain las direcciones de partida (tokens y wallets conocidas).
//  2. Sacar los tokens que compraron las conocidas (la "base").
//  3. Armar el universo de candidatas: compradores del token objetivo (o de una
//     muestra de tokens de la base) y contrapartes de fondeo de las conocidas.
//  4. Medir las señales de cada candidata, detectar wallets de servicio,
//     puntuar y ordenar.

import { esDireccionValida, sugerirParecidas } from './difuso.mjs';
import { formatearHora } from './pistas.mjs';
import { calcularSenales, construirBase } from './senales.mjs';
import { detectarServicio } from './servicios.mjs';
import { puntuar } from './puntaje.mjs';

export class ErrorVerificacion extends Error {
  constructor(mensaje, sugerencias = []) {
    super(mensaje);
    this.name = 'ErrorVerificacion';
    this.sugerencias = sugerencias;
  }
}

const DIA = 86400;

export async function atribuir(proveedor, pistas, opciones = {}) {
  const { margenSeg = 1800, muestra = 3, maxCandidatas = 150, progreso = () => {} } = opciones;
  const simbolo = (m) => proveedor.simbolo?.(m) || `${m.slice(0, 4)}…${m.slice(-4)}`;

  // 1. Verificación de las direcciones de partida -----------------------------
  const verificacion = [];
  for (const [rol, lista] of [['token', pistas.tokens], ['conocida', pistas.conocidas]]) {
    for (const d of lista) {
      if (!esDireccionValida(d)) throw new ErrorVerificacion(`La dirección de ${rol} "${d}" no es base58 válida (¿se copió de una captura?)`);
      const v = await proveedor.verificar(d);
      if (!v.existe) {
        const sug = proveedor.universo ? sugerirParecidas(d, proveedor.universo()) : [];
        throw new ErrorVerificacion(`La dirección de ${rol} ${d} no tiene actividad on-chain; probablemente se leyó mal`, sug);
      }
      if (rol === 'token' && v.tipo !== 'token') throw new ErrorVerificacion(`${d} existe pero no es un token (mint)`);
      verificacion.push({ direccion: d, rol, ...v });
    }
  }
  progreso(`verificada(s) en la fuente de datos ${verificacion.length} dirección(es) de partida`);

  // 2. Base: tokens comprados por las conocidas -------------------------------
  const conocidas = new Set(pistas.conocidas);
  const historialConocidas = new Map();
  for (const w of conocidas) historialConocidas.set(w, await proveedor.historialDeWallet(w, null));
  const base = construirBase(new Map([...historialConocidas].map(([w, h]) => [w, h.operaciones])));
  progreso(`base: ${base.size} tokens comprados por ${conocidas.size} wallet(s) conocida(s)`);

  // 3. Universo de candidatas -------------------------------------------------
  let tokensMuestra = pistas.tokens;
  if (!tokensMuestra.length) {
    // Sin token indicado: los tokens que más conocidas compraron, los más recientes primero.
    tokensMuestra = [...base].sort((a, b) => b[1].wallets.size - a[1].wallets.size || b[1].t - a[1].t).slice(0, muestra).map(([m]) => m);
  }
  const candidatas = new Map();
  const agregar = (w, origen) => {
    if (conocidas.has(w)) return;
    if (!candidatas.has(w)) candidatas.set(w, new Set());
    candidatas.get(w).add(origen);
  };
  const hayVentana = pistas.desde !== null || pistas.hasta !== null;
  for (const mint of tokensMuestra) {
    let rango = null;
    if (hayVentana) rango = { desde: (pistas.desde ?? pistas.hasta) - margenSeg, hasta: (pistas.hasta ?? pistas.desde) + margenSeg };
    else if (base.has(mint)) rango = { desde: base.get(mint).t - margenSeg, hasta: base.get(mint).t + margenSeg };
    for (const op of await proveedor.operacionesDeToken(mint, rango)) {
      if (op.lado === 'compra') agregar(op.wallet, `compró ${simbolo(mint)}`);
    }
  }
  for (const [, h] of historialConocidas) {
    for (const x of h.transferencias) {
      if (conocidas.has(x.de) && !conocidas.has(x.a)) agregar(x.a, 'recibió SOL de una conocida');
      if (conocidas.has(x.a) && !conocidas.has(x.de)) agregar(x.de, 'envió SOL a una conocida');
    }
  }
  let lista = [...candidatas];
  const recortadas = Math.max(0, lista.length - maxCandidatas);
  if (recortadas) lista = lista.sort((a, b) => b[1].size - a[1].size).slice(0, maxCandidatas);
  progreso(`universo: ${lista.length} candidatas${recortadas ? ` (${recortadas} omitidas por --max-candidatas)` : ''}`);

  // 4. Señales, servicios y puntaje ------------------------------------------
  const tiemposBase = [...base.values()].map((b) => b.t);
  const rangoComparacion = tiemposBase.length ? { desde: Math.min(...tiemposBase) - DIA, hasta: Math.max(...tiemposBase) + DIA } : null;
  const resultados = [];
  let i = 0;
  for (const [wallet, origen] of lista) {
    if (++i % 25 === 0) progreso(`analizadas ${i} de ${lista.length}`);
    const h = await proveedor.historialDeWallet(wallet, rangoComparacion);
    const senales = calcularSenales({ wallet, operaciones: h.operaciones, transferencias: h.transferencias, base, conocidas, pistas });
    const servicios = detectarServicio(wallet, { compras: senales.compras, transferencias: h.transferencias });
    const r = puntuar(senales, servicios, pistas);
    resultados.push({
      wallet,
      ...r,
      servicios,
      origen: [...origen],
      evidencia: {
        compras: senales.compras,
        transferencias: h.transferencias.length,
        coincidencia: senales.coincidencia || null,
        separacionMedianaSeg: senales.separacion?.medianaSeg ?? null,
        tokensCompartidos: (senales.separacion?.ejemplos || []).map((g) => ({ mint: g.mint, simbolo: simbolo(g.mint), separacionSeg: g.seg })),
        comprasObjetivo: senales.objetivo.map((o) => ({ mint: o.mint, simbolo: simbolo(o.mint), hora: formatearHora(o.t, pistas.zona), invertido: redondear(o.invertido), recuperado: redondear(o.recuperado), firma: o.firma })),
        direccion: senales.direccion ? { puntaje: redondear(senales.direccion.puntaje), patron: senales.direccion.patron.texto } : null,
        vinculo: senales.vinculo ? senales.vinculo.ejemplos.map((x) => ({ firma: x.firma, hora: formatearHora(x.t, pistas.zona), de: x.de, a: x.a, sol: redondear(x.sol) })) : null,
      },
    });
  }
  resultados.sort((a, b) => (a.descartada - b.descartada) || (b.puntaje - a.puntaje));
  resultados.forEach((r, k) => { r.posicion = k + 1; });

  return {
    generado: new Date().toISOString(),
    proveedor: proveedor.nombre,
    pistas: serializarPistas(pistas),
    verificacion,
    base: { conocidas: [...conocidas], tokens: base.size },
    tokensMuestra: tokensMuestra.map((m) => ({ mint: m, simbolo: simbolo(m) })),
    totales: {
      candidatas: resultados.length,
      descartadas: resultados.filter((r) => r.descartada).length,
      alta: resultados.filter((r) => r.nivel === 'alta').length,
      media: resultados.filter((r) => r.nivel === 'media').length,
    },
    candidatas: resultados,
  };
}

const redondear = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

function serializarPistas(p) {
  return {
    tokens: p.tokens,
    conocidas: p.conocidas,
    desde: p.desde !== null ? formatearHora(p.desde, p.zona) : null,
    hasta: p.hasta !== null ? formatearHora(p.hasta, p.zona) : null,
    zona: p.zona,
    monto: p.monto?.texto ?? null,
    recuperado: p.recuperado?.texto ?? null,
    patrones: p.patrones.map((x) => x.texto),
  };
}
