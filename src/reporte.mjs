// Salidas: tabla para la terminal y reporte HTML autocontenido.

import { duracion } from './puntaje.mjs';

const corta = (d) => `${d.slice(0, 4)}…${d.slice(-4)}`;
const razon = (c, senal) => c.razones.find((r) => r.senal === senal);
const marca = (r) => (!r ? '—' : r.valor >= 0.99 ? 'sí' : r.valor > 0 ? 'cerca' : 'no');
const pct = (x) => `${Math.round(x * 100)} %`;

function columnas(c) {
  const co = c.evidencia.coincidencia;
  const nota = c.descartada ? c.motivosDescarte[0].replace(/:.*/, '') : c.razones.some((r) => r.senal === 'vinculo') ? 'vínculo de fondeo' : '';
  return {
    '#': String(c.posicion),
    wallet: corta(c.wallet),
    puntaje: c.puntaje.toFixed(1),
    nivel: c.nivel,
    coincid: co ? pct(co.pct) : '—',
    separac: c.evidencia.separacionMedianaSeg !== null ? duracion(c.evidencia.separacionMedianaSeg) : '—',
    ventana: marca(razon(c, 'ventana')),
    monto: marca(razon(c, 'monto')),
    direcc: razon(c, 'direccion') ? pct(razon(c, 'direccion').valor) : '—',
    nota,
  };
}

function tabla(filas) {
  if (!filas.length) return '  (ninguna)\n';
  const claves = Object.keys(filas[0]);
  const ancho = Object.fromEntries(claves.map((k) => [k, Math.max(k.length, ...filas.map((f) => f[k].length))]));
  const linea = (f) => '  ' + claves.map((k) => (['#', 'puntaje', 'coincid', 'separac', 'direcc'].includes(k) ? f[k].padStart(ancho[k]) : f[k].padEnd(ancho[k]))).join('  ').trimEnd();
  return [linea(Object.fromEntries(claves.map((k) => [k, k]))), '  ' + claves.map((k) => '-'.repeat(ancho[k])).join('  '), ...filas.map(linea)].join('\n') + '\n';
}

export function tablaTerminal(res, { top = 15, detalle = 3 } = {}) {
  const vivas = res.candidatas.filter((c) => !c.descartada);
  const descartadas = res.candidatas.filter((c) => c.descartada);
  let s = '';
  if (!res.base.conocidas.length) s += '\nAviso: sin --conocida solo se miden indicios (ventana, monto, dirección); el nivel máximo es "media".\n';
  s += `\nCandidatas: ${res.totales.candidatas} | confianza alta: ${res.totales.alta} | media: ${res.totales.media} | descartadas: ${res.totales.descartadas}\n\n`;
  s += tabla(vivas.slice(0, top).map(columnas));
  if (vivas.length > top) s += `  … y ${vivas.length - top} más (ver JSON)\n`;
  s += `\nPor qué (las ${Math.min(detalle, vivas.length)} primeras):\n`;
  for (const c of vivas.slice(0, detalle)) {
    s += `\n  ${c.posicion}. ${c.wallet}  ->  ${c.puntaje.toFixed(1)} (${c.nivel})\n`;
    for (const r of c.razones) s += `     ${r.signo} [${r.senal} ×${r.peso}] ${r.texto}\n`;
  }
  s += `\nDescartadas (${descartadas.length}):\n`;
  // Las wallets de servicio se muestran una por una (son la trampa principal);
  // el resto se agrupa por motivo.
  for (const c of descartadas.filter((x) => x.servicios.length)) s += `  ${corta(c.wallet)}  ${c.motivosDescarte.join(' | ')}\n`;
  const grupos = new Map();
  for (const c of descartadas.filter((x) => !x.servicios.length)) {
    const m = c.motivosDescarte[0];
    if (!grupos.has(m)) grupos.set(m, []);
    grupos.get(m).push(corta(c.wallet));
  }
  for (const [m, ws] of grupos) s += `  ${m}: ${ws.length} wallet(s) — ${ws.slice(0, 4).join(', ')}${ws.length > 4 ? ', …' : ''}\n`;
  return s;
}

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export function reporteHtml(res, { titulo = 'Reporte de atribución' } = {}) {
  const p = res.pistas;
  const pistasHtml = [
    ['Tokens', p.tokens.map(corta).join(', ') || '—'],
    ['Wallets conocidas', p.conocidas.map(corta).join(', ') || '—'],
    ['Ventana', p.desde || p.hasta ? `${p.desde ?? '…'} → ${p.hasta ?? '…'} (UTC${p.zona})` : '—'],
    ['Monto invertido', p.monto ?? '—'],
    ['Monto recuperado', p.recuperado ?? '—'],
    ['Patrones de dirección', p.patrones.join(', ') || '—'],
  ].map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');

  const fila = (c) => {
    const col = columnas(c);
    const razones = c.razones.map((r) => `<li class="s${r.signo === '+' ? 'mas' : r.signo === '−' ? 'menos' : 'igual'}"><b>${esc(r.signo)}</b> <span class="tag">${esc(r.senal)} ×${r.peso}</span> ${esc(r.texto)}</li>`).join('');
    const descarte = c.motivosDescarte.map((m) => `<li class="smenos"><b>×</b> ${esc(m)}</li>`).join('');
    const ev = c.evidencia;
    const compartidos = ev.tokensCompartidos.map((t) => `${esc(t.simbolo)} (${duracion(t.separacionSeg)})`).join(', ');
    const objetivo = ev.comprasObjetivo.map((o) => `${esc(o.simbolo)} a las ${esc(o.hora)}, ${o.invertido} SOL, firma <code>${esc(o.firma)}</code>`).join('<br>');
    return `<tr class="${esc(c.nivel)}">
      <td>${col['#']}</td><td><code title="${esc(c.wallet)}">${esc(col.wallet)}</code></td>
      <td class="num"><b>${col.puntaje}</b></td><td><span class="nivel ${esc(c.nivel)}">${esc(c.nivel)}</span></td>
      <td class="num">${esc(col.coincid)}</td><td class="num">${esc(col.separac)}</td><td>${esc(col.ventana)}</td><td>${esc(col.monto)}</td><td class="num">${esc(col.direcc)}</td>
      <td><details><summary>ver</summary><p class="dir"><code>${esc(c.wallet)}</code></p><ul>${descarte}${razones}</ul>
      ${compartidos ? `<p><b>Tokens compartidos (más cercanos):</b> ${compartidos}</p>` : ''}
      ${objetivo ? `<p><b>Compra del token objetivo:</b><br>${objetivo}</p>` : ''}
      <p><b>Cómo entró al análisis:</b> ${esc(c.origen.join('; '))}</p></details></td></tr>`;
  };

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>
:root{--fondo:#f7f7f5;--texto:#1d1d1b;--suave:#6b6b66;--borde:#deddd7;--tarjeta:#fff;--alta:#1f7a4d;--media:#a86b00;--baja:#6b6b66;--desc:#b3261e}
@media (prefers-color-scheme:dark){:root{--fondo:#161615;--texto:#ecebe6;--suave:#a3a29c;--borde:#33332f;--tarjeta:#1f1f1d;--alta:#5cc28f;--media:#e0a43a;--baja:#a3a29c;--desc:#f2867e}}
body{margin:0;background:var(--fondo);color:var(--texto);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}
.sub{color:var(--suave);margin:0 0 20px}
.tarjeta{background:var(--tarjeta);border:1px solid var(--borde);border-radius:10px;padding:12px 16px;overflow-x:auto}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--borde);vertical-align:top}
th{font-weight:600;color:var(--suave);font-size:13px}.num{text-align:right;font-variant-numeric:tabular-nums}
.nivel{font-size:12px;font-weight:600;padding:2px 8px;border-radius:99px;border:1px solid currentColor}
.nivel.alta{color:var(--alta)}.nivel.media{color:var(--media)}.nivel.baja{color:var(--baja)}.nivel.descartada{color:var(--desc)}
tr.descartada td{opacity:.75}
ul{margin:6px 0;padding-left:18px}li{margin:2px 0}.smas b{color:var(--alta)}.smenos b{color:var(--desc)}.sigual b{color:var(--media)}
.tag{font-size:12px;color:var(--suave)}code{font-size:13px}.dir code{word-break:break-all}
.resumen{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:8px}.resumen div{background:var(--tarjeta);border:1px solid var(--borde);border-radius:10px;padding:8px 14px}
.resumen b{display:block;font-size:20px}
.nota{color:var(--suave);font-size:13px;margin-top:24px}
</style></head><body><main>
<h1>${esc(titulo)}</h1>
<p class="sub">Generado ${esc(res.generado)} · proveedor de datos: ${esc(res.proveedor)} · base: ${res.base.tokens} tokens de ${res.base.conocidas.length} wallet(s) conocida(s)</p>
<div class="resumen"><div><b>${res.totales.candidatas}</b>candidatas</div><div><b>${res.totales.alta}</b>confianza alta</div><div><b>${res.totales.media}</b>confianza media</div><div><b>${res.totales.descartadas}</b>descartadas</div></div>
${res.base.conocidas.length ? '' : '<p class="nota">Sin wallets conocidas solo se miden indicios (ventana, monto, dirección): el nivel máximo es "media".</p>'}
<h2>Pistas</h2><div class="tarjeta"><table>${pistasHtml}</table></div>
<h2>Candidatas ordenadas</h2>
<div class="tarjeta"><table><thead><tr><th>#</th><th>Wallet</th><th class="num">Puntaje</th><th>Nivel</th><th class="num">Coincid.</th><th class="num">Separación</th><th>Ventana</th><th>Monto</th><th class="num">Dirección</th><th>Evidencia</th></tr></thead>
<tbody>${res.candidatas.map(fila).join('')}</tbody></table></div>
<p class="nota">La atribución es probabilística: el puntaje ordena hipótesis para que un analista las verifique; no prueba titularidad. Datos: solo información pública de la cadena.</p>
</main></body></html>`;
}
