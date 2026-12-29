#!/usr/bin/env node
// Motor de atribución de wallets: CLI.
// Ejecute `node atribuir.mjs --ayuda` para ver las opciones.

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { construirPistas } from './src/pistas.mjs';
import { atribuir, ErrorVerificacion } from './src/motor.mjs';
import { tablaTerminal, reporteHtml } from './src/reporte.mjs';
import { ProveedorOffline } from './src/proveedores/offline.mjs';
import { ProveedorHelius } from './src/proveedores/helius.mjs';

const AYUDA = `
Motor de atribución de wallets (Solana) — encuentra y ordena las wallets que
probablemente controla un mismo actor, a partir de pistas parciales.

Uso:
  node atribuir.mjs [pistas] [opciones]
  node atribuir.mjs --caso datos/caso-demo.json        (demo sin clave)

Pistas (cualquier combinación; se necesita al menos --token o --conocida):
  --token <mint>          token que se sabe que compró (repetible)
  --conocida <wallet>     wallet ya atribuida al mismo actor (repetible)
  --desde / --hasta       ventana aproximada de la compra: "2026-06-15 14:02"
  --zona <±HH:MM>         zona horaria de la ventana (por defecto -05:00, Colombia)
  --monto <x>             SOL invertido aprox.: 2.5±20%, 2.5+-20%, 2-3
  --recuperado <x>        SOL recuperado aprox., mismo formato
  --prefijo <txt>         inicio de dirección visto en un panel (repetible)
  --sufijo <txt>          final de dirección visto en un panel (repetible)
  --patron <A…Z>          inicio y final de UNA misma dirección: "4kQm…7vRe"

Opciones:
  --caso <archivo.json>   lee las pistas de un archivo (los flags lo sobrescriben)
  --dataset <archivo>     usa el proveedor offline con ese dataset
  --proveedor <nombre>    offline | helius (por defecto: helius si hay HELIUS_API_KEY)
  --margen <min>          minutos alrededor de la ventana para listar compradores (30)
  --muestra <n>           sin --token: cuántos tokens de las conocidas explorar (3)
  --max-candidatas <n>    tope de candidatas a analizar (150)
  --max-paginas <n>       Helius: páginas de 100 transacciones por dirección (10)
  --top <n>               filas en la tabla (15)
  --salida <carpeta>      dónde escribir JSON y HTML (salida/)
  --nombre <base>         nombre de los archivos de salida
  --guardar-dataset <f>   Helius: guarda lo descargado en formato offline
  --ayuda, -h
`;

const opciones = {
  token: { type: 'string', multiple: true }, conocida: { type: 'string', multiple: true },
  desde: { type: 'string' }, hasta: { type: 'string' }, zona: { type: 'string' },
  monto: { type: 'string' }, recuperado: { type: 'string' },
  prefijo: { type: 'string', multiple: true }, sufijo: { type: 'string', multiple: true }, patron: { type: 'string', multiple: true },
  caso: { type: 'string' }, dataset: { type: 'string' }, proveedor: { type: 'string' },
  margen: { type: 'string' }, muestra: { type: 'string' }, 'max-candidatas': { type: 'string' }, 'max-paginas': { type: 'string' },
  top: { type: 'string' }, salida: { type: 'string' }, nombre: { type: 'string' }, 'guardar-dataset': { type: 'string' },
  ayuda: { type: 'boolean', short: 'h' },
};

function salir(mensaje, codigo = 1) {
  console.error(`\nError: ${mensaje}\n`);
  process.exit(codigo);
}

async function main() {
  let args;
  try { args = parseArgs({ options: opciones, allowPositionals: false }).values; } catch (e) { salir(`${e.message}\n${AYUDA}`, 2); }
  if (args.ayuda) { console.log(AYUDA); return; }

  try { process.loadEnvFile(); } catch { /* sin .env: se usa el entorno */ }

  // Un archivo de caso aporta pistas por defecto; sus rutas son relativas al archivo.
  let caso = {};
  if (args.caso) {
    caso = JSON.parse(fs.readFileSync(args.caso, 'utf8'));
    if (caso.dataset) caso.dataset = path.resolve(path.dirname(args.caso), caso.dataset);
  }
  const o = { ...caso, ...Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)) };

  let pistas;
  try { pistas = construirPistas(o); } catch (e) { salir(e.message, 2); }

  const nombreProveedor = o.proveedor || (o.dataset ? 'offline' : process.env.HELIUS_API_KEY ? 'helius' : null);
  let proveedor;
  if (nombreProveedor === 'offline') {
    if (!o.dataset) salir('El proveedor offline necesita --dataset <archivo.json>', 2);
    proveedor = new ProveedorOffline(o.dataset);
  } else if (nombreProveedor === 'helius') {
    try { proveedor = new ProveedorHelius({ maxPaginas: Number(o['max-paginas'] || 10) }); } catch (e) { salir(e.message, 2); }
  } else {
    salir('No hay fuente de datos: use --dataset <archivo> (offline) o defina HELIUS_API_KEY (ver .env.example)', 2);
  }

  const progreso = (m) => process.stderr.write(`  · ${m}\n`);
  console.error(`\nMotor de atribución · proveedor ${proveedor.nombre}${proveedor.descripcion ? ` · ${proveedor.descripcion}` : ''}`);

  let res;
  try {
    res = await atribuir(proveedor, pistas, {
      margenSeg: Number(o.margen || 30) * 60,
      muestra: Number(o.muestra || 3),
      maxCandidatas: Number(o['max-candidatas'] || 150),
      progreso,
    });
  } catch (e) {
    if (e instanceof ErrorVerificacion) {
      let m = e.message;
      if (e.sugerencias.length) m += '\n  ¿Quiso decir?\n' + e.sugerencias.map((s) => `    ${s.direccion}  (${Math.round(s.similitud * 100)} % parecida)`).join('\n');
      salir(m, 3);
    }
    throw e;
  }

  console.log(tablaTerminal(res, { top: Number(o.top || 15) }));

  const carpeta = o.salida || 'salida';
  fs.mkdirSync(carpeta, { recursive: true });
  const base = o.nombre || `atribucion-${res.generado.slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}`;
  const rutaJson = path.join(carpeta, `${base}.json`);
  const rutaHtml = path.join(carpeta, `${base}.html`);
  fs.writeFileSync(rutaJson, JSON.stringify(res, null, 2));
  fs.writeFileSync(rutaHtml, reporteHtml(res, { titulo: caso.titulo || 'Reporte de atribución' }));
  console.log(`Escrito: ${rutaJson}\nEscrito: ${rutaHtml}`);

  if (o['guardar-dataset'] && proveedor.exportarDataset) {
    fs.writeFileSync(o['guardar-dataset'], JSON.stringify(proveedor.exportarDataset()));
    console.log(`Dataset guardado: ${o['guardar-dataset']} (contiene direcciones reales: no lo publique)`);
  }
}

main().catch((e) => salir(e.stack || e.message));
