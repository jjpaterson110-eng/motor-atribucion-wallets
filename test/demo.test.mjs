// Prueba de punta a punta sobre el dataset sintético: el motor no conoce la
// "verdad"; la prueba la usa para comprobar el resultado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atribuir, ErrorVerificacion } from '../src/motor.mjs';
import { construirPistas } from '../src/pistas.mjs';
import { ProveedorOffline } from '../src/proveedores/offline.mjs';
import { reporteHtml, tablaTerminal } from '../src/reporte.mjs';

const DATOS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'datos');
const caso = JSON.parse(fs.readFileSync(path.join(DATOS, 'caso-demo.json'), 'utf8'));
const verdad = JSON.parse(fs.readFileSync(path.join(DATOS, 'demo-verdad.json'), 'utf8'));
const proveedor = new ProveedorOffline(path.join(DATOS, 'demo.json'));
const porWallet = (res) => new Map(res.candidatas.map((c) => [c.wallet, c]));

test('demo: las 3 wallets ocultas quedan en el top 3 con confianza alta', async () => {
  const res = await atribuir(proveedor, construirPistas(caso));
  const top3 = res.candidatas.slice(0, 3);
  assert.deepEqual(new Set(top3.map((c) => c.wallet)), new Set(verdad.ocultas));
  assert.ok(top3.every((c) => c.nivel === 'alta'));
  for (const c of top3) {
    assert.ok(c.evidencia.coincidencia.pct >= 0.8, `coincidencia ${c.evidencia.coincidencia.pct}`);
    assert.ok(c.evidencia.separacionMedianaSeg <= 10, `separación ${c.evidencia.separacionMedianaSeg}`);
  }
});

test('demo: el relé y el exchange se detectan como servicio y se descartan', async () => {
  const m = porWallet(await atribuir(proveedor, construirPistas(caso)));
  assert.equal(m.get(verdad.rele).descartada, true);
  assert.ok(m.get(verdad.rele).servicios.some((s) => s.tipo === 'relé'));
  assert.equal(m.get(verdad.exchange).descartada, true);
  assert.ok(m.get(verdad.exchange).servicios.some((s) => s.tipo === 'exchange'));
});

test('demo: el señuelo (mismo sufijo) y el seguidor no llegan a confianza alta', async () => {
  const m = porWallet(await atribuir(proveedor, construirPistas(caso)));
  assert.equal(m.get(verdad.senuelo).descartada, true);
  assert.notEqual(m.get(verdad.seguidor).nivel, 'alta');
});

test('demo: solo con las 2 conocidas (sin token, ventana ni dirección) también aparecen las 3', async () => {
  const res = await atribuir(proveedor, construirPistas({ conocida: caso.conocida }));
  const top3 = res.candidatas.slice(0, 3).map((c) => c.wallet);
  assert.deepEqual(new Set(top3), new Set(verdad.ocultas));
});

test('una dirección mal leída se rechaza antes de analizar y se sugiere la correcta', async () => {
  const mal = caso.conocida[0].slice(0, -1) + (caso.conocida[0].endsWith('a') ? 'b' : 'a');
  await assert.rejects(
    atribuir(proveedor, construirPistas({ conocida: [mal] })),
    (e) => e instanceof ErrorVerificacion && e.sugerencias[0]?.direccion === caso.conocida[0],
  );
});

test('las salidas de texto y HTML se generan sin errores', async () => {
  const res = await atribuir(proveedor, construirPistas(caso));
  assert.match(tablaTerminal(res), /confianza alta: 3/);
  const html = reporteHtml(res);
  assert.match(html, /^<!doctype html>/);
  assert.ok(!html.includes('<script'));
});
