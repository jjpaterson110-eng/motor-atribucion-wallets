import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectarServicio } from '../src/servicios.mjs';

const W = 'SrvcHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGKx1o';
const otra = (i) => `Otra${String(i).padStart(40, 'x')}`;
const tipos = (r) => r.map((x) => x.tipo);

test('relé: reenvía 1:1, en segundos, a una contraparte exclusiva', () => {
  const tr = [];
  [3, 5.5, 2, 8].forEach((sol, i) => {
    tr.push({ t: 1000 * i, de: otra(1), a: W, sol });
    tr.push({ t: 1000 * i + 4, de: W, a: otra(2), sol: sol - 0.000005 });
  });
  assert.deepEqual(tipos(detectarServicio(W, { compras: 0, transferencias: tr })), ['relé']);
});

test('exchange: volumen y contrapartes fuera de escala', () => {
  const tr = Array.from({ length: 80 }, (_, i) => ({ t: i, de: W, a: otra(i), sol: 30 }));
  const r = detectarServicio(W, { compras: 0, transferencias: tr });
  assert.ok(tipos(r).includes('exchange'));
  assert.ok(!tipos(r).includes('infraestructura')); // ya tiene un tipo más específico
});

test('repartidor: una fuente, muchos destinos, sin operar', () => {
  const tr = [{ t: 0, de: otra(0), a: W, sol: 20 }, ...Array.from({ length: 16 }, (_, i) => ({ t: 10 + i, de: W, a: otra(i + 1), sol: 1 }))];
  assert.deepEqual(tipos(detectarServicio(W, { compras: 0, transferencias: tr })), ['repartidor']);
});

test('infraestructura: sin compras propias y sin otro patrón', () => {
  assert.deepEqual(tipos(detectarServicio(W, { compras: 0, transferencias: [] })), ['infraestructura']);
});

test('una wallet operativa normal no se etiqueta', () => {
  const tr = [{ t: 0, de: otra(1), a: W, sol: 10 }, { t: 5000, de: W, a: otra(2), sol: 4 }];
  assert.deepEqual(detectarServicio(W, { compras: 25, transferencias: tr }), []);
});
