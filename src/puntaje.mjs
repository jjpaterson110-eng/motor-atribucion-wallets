// Puntaje de atribución: combina las señales disponibles en un número 0-100
// y deja por escrito por qué sube o baja.
//
// Puntaje = Σ(peso · valor) / Σ(peso de las señales disponibles) · 100
// - Cada señal vale entre 0 y 1.
// - Solo entran las señales para las que hay pista o datos (si no se dio una
//   ventana de tiempo, la ventana no suma ni resta).
// - El vínculo de fondeo es una señal que solo suma: no haber recibido SOL de
//   una conocida no es evidencia en contra.
// - Las reglas de descarte del método validado se aplican aparte.

import { formatearHora } from './pistas.mjs';

export const PESOS = {
  coincidencia: 30, // % de sus tokens que también compraron las conocidas
  separacion: 25,   // segundos (mediana) entre su compra y la de las conocidas
  direccion: 15,    // parecido con el prefijo/sufijo visto en un panel
  ventana: 10,      // compró dentro de la ventana de tiempo indicada
  monto: 10,        // invirtió / recuperó un monto parecido al indicado
  vinculo: 10,      // transfirió SOL directamente con una conocida (solo suma)
};

export const UMBRALES = {
  coincidenciaMinima: 0.20,  // descarte: comparte menos del 20 % de sus tokens
  separacionMaximaSeg: 300,  // descarte: separación mediana mayor a 5 minutos
  coincidenciaPlena: 0.80,   // desde aquí la señal vale 1
  separacionMediaSeg: 30,    // a 30 s la señal vale 0,5
  muestraMinima: 3,          // con menos tokens compartidos se reduce la confianza
  nivelAlto: 75,
  nivelMedio: 50,
};

const pct = (x) => `${Math.round(x * 100)} %`;
const num = (x, d = 2) => Number(x).toFixed(d).replace('.', ',');
export const duracion = (seg) => (seg < 90 ? `${Math.round(seg)} s` : seg < 5400 ? `${num(seg / 60, 1)} min` : `${num(seg / 3600, 1)} h`);
const corta = (d) => `${d.slice(0, 4)}…${d.slice(-4)}`;

// ---- Funciones de cada señal (0..1) ---------------------------------------

export function valorCoincidencia(proporcion, compartidos, u = UMBRALES) {
  return Math.min(1, proporcion / u.coincidenciaPlena) * Math.min(1, compartidos / u.muestraMinima);
}

export function valorSeparacion(segundos, u = UMBRALES) {
  return 1 / (1 + (segundos / u.separacionMediaSeg) ** 2);
}

/** 1 dentro de la ventana; afuera decae linealmente hasta 0 a un "ancho" de distancia (mínimo 1 min). */
export function valorVentana(t, desde, hasta) {
  const lo = desde ?? -Infinity, hi = hasta ?? Infinity;
  if (t >= lo && t <= hi) return 1;
  const ancho = Number.isFinite(lo) && Number.isFinite(hi) ? Math.max(60, hi - lo) : 300;
  const distancia = t < lo ? lo - t : t - hi;
  return Math.max(0, 1 - distancia / ancho);
}

/** 1 dentro de la tolerancia; afuera decae hasta 0 a otra tolerancia de distancia. */
export function valorMonto(x, { valor, tol }) {
  const error = Math.abs(x - valor) / valor;
  if (error <= tol + 1e-9) return 1;
  return Math.max(0, 1 - (error - tol) / Math.max(tol, 0.05));
}

// ---- Combinación ----------------------------------------------------------

/**
 * @param {object} senales   salida de calcularSenales
 * @param {Array}  servicios salida de detectarServicio
 * @param {object} pistas
 */
export function puntuar(senales, servicios, pistas) {
  const partes = [];   // { senal, valor, peso, soloSuma, texto }
  const motivosDescarte = [];
  const add = (senal, valor, texto, soloSuma = false) => partes.push({ senal, valor, peso: PESOS[senal], soloSuma, texto });

  if (senales.coincidencia) {
    const c = senales.coincidencia;
    let texto = `comparte el ${pct(c.pct)} de sus tokens con las conocidas (${c.compartidos} de ${c.total})`;
    if (c.compartidos > 0 && c.compartidos < UMBRALES.muestraMinima) texto += '; muestra pequeña, pesa menos';
    add('coincidencia', valorCoincidencia(c.pct, c.compartidos), texto);
    if (c.total > 0 && c.pct < UMBRALES.coincidenciaMinima) motivosDescarte.push(`coincidencia menor al ${pct(UMBRALES.coincidenciaMinima)}`);
  }

  if (senales.coincidencia) {
    const sp = senales.separacion;
    if (sp) {
      add('separacion', valorSeparacion(sp.medianaSeg), `compra a ${duracion(sp.medianaSeg)} de las conocidas (mediana en ${sp.muestras} tokens compartidos)`);
      if (sp.medianaSeg > UMBRALES.separacionMaximaSeg) motivosDescarte.push(`separación mediana mayor a ${duracion(UMBRALES.separacionMaximaSeg)}`);
    } else {
      add('separacion', 0, 'no comparte tokens con las conocidas, no hay separación que medir');
    }
  }

  if (pistas.desde !== null || pistas.hasta !== null) {
    if (!senales.objetivo.length) {
      add('ventana', 0, 'no compró el token indicado');
    } else {
      const mejor = senales.objetivo.map((o) => ({ o, v: valorVentana(o.t, pistas.desde, pistas.hasta) })).sort((a, b) => b.v - a.v)[0];
      const hora = formatearHora(mejor.o.t, pistas.zona).slice(11);
      let texto;
      if (mejor.v === 1) texto = `compró a las ${hora}, dentro de la ventana`;
      else {
        const ref = pistas.desde !== null && mejor.o.t < pistas.desde ? pistas.desde : pistas.hasta;
        texto = `compró a las ${hora}, ${duracion(Math.abs(mejor.o.t - ref))} ${mejor.o.t < ref ? 'antes' : 'después'} de la ventana`;
      }
      add('ventana', mejor.v, texto);
    }
  }

  if (pistas.monto || pistas.recuperado) {
    if (!senales.objetivo.length) {
      add('monto', 0, 'no compró el token indicado, no hay monto que comparar');
    } else {
      const evalua = (o) => {
        const vs = [], textos = [];
        if (pistas.monto) { vs.push(valorMonto(o.invertido, pistas.monto)); textos.push(`invirtió ${num(o.invertido)} SOL (pista ${pistas.monto.texto})`); }
        if (pistas.recuperado) { vs.push(valorMonto(o.recuperado, pistas.recuperado)); textos.push(`recuperó ${num(o.recuperado)} SOL (pista ${pistas.recuperado.texto})`); }
        return { v: vs.reduce((a, b) => a + b, 0) / vs.length, texto: textos.join('; ') };
      };
      const mejor = senales.objetivo.map(evalua).sort((a, b) => b.v - a.v)[0];
      add('monto', mejor.v, mejor.texto);
    }
  }

  if (senales.direccion) {
    const d = senales.direccion;
    const desc = d.partes.map((p) => {
      const lectura = p.cambios.length ? ` leyendo ${p.cambios.join(', ')}` : ' exacto';
      return `${p.parte} "${p.pista}" ≈ "${p.fragmento}"${lectura}`;
    }).join('; ');
    const texto = d.puntaje >= 0.7 ? `dirección encaja con la pista: ${desc}` : `dirección no se parece a las pistas (mejor: ${pct(d.puntaje)}; ${desc})`;
    add('direccion', d.puntaje, texto);
  }

  if (senales.vinculo) {
    const v = senales.vinculo;
    add('vinculo', 1, `transfirió ${num(v.sol)} SOL directamente con una conocida (${v.transferencias} transferencia${v.transferencias > 1 ? 's' : ''})`, true);
  }

  motivosDescarte.unshift(...servicios.map((s) => `wallet de servicio (${s.tipo}): ${s.motivo}`));

  // Σ peso·valor / Σ peso (las señales "solo suma" entran solo si aportan).
  const activas = partes.filter((p) => !p.soloSuma || p.valor > 0);
  const pesoTotal = activas.reduce((a, p) => a + p.peso, 0);
  const puntaje = pesoTotal ? (activas.reduce((a, p) => a + p.peso * p.valor, 0) / pesoTotal) * 100 : 0;

  const descartada = motivosDescarte.length > 0;
  let nivel = descartada ? 'descartada' : puntaje >= UMBRALES.nivelAlto ? 'alta' : puntaje >= UMBRALES.nivelMedio ? 'media' : 'baja';
  // Sin wallets conocidas no hay señal de coordinación: ventana, monto y
  // dirección son indicios circunstanciales y no bastan para confianza alta.
  if (nivel === 'alta' && !senales.coincidencia) nivel = 'media';
  const razones = partes.map((p) => ({
    senal: p.senal,
    signo: p.valor >= 0.7 ? '+' : p.valor <= 0.3 ? '−' : '≈',
    valor: Math.round(p.valor * 100) / 100,
    peso: p.peso,
    texto: p.texto,
  }));
  return { puntaje: Math.round(puntaje * 10) / 10, nivel, descartada, motivosDescarte, razones };
}

export { corta };
