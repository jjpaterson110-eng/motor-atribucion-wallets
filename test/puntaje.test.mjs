import { test } from 'node:test';
import assert from 'node:assert/strict';
import { puntuar, valorCoincidencia, valorSeparacion, valorVentana, valorMonto, PESOS } from '../src/puntaje.mjs';
import { construirPistas, parsearMonto, parsearFecha } from '../src/pistas.mjs';
import { calcularSenales, construirBase, mediana } from '../src/senales.mjs';

const W = 'y74wgHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGKx1o';
const K = 'KnwnHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGAAAA';
const T = 'TknoHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGBBBB';

const pistasBase = (extra = {}) => construirPistas({ conocida: [K], ...extra });

// ---- Funciones de cada señal -------------------------------------------------

test('separación: segundos valen casi 1, 30 s valen 0,5, 5 min casi 0', () => {
  assert.ok(valorSeparacion(5) > 0.95);
  assert.equal(valorSeparacion(30), 0.5);
  assert.ok(valorSeparacion(300) < 0.02);
});

test('coincidencia: plena desde 80 %, y con muestra pequeña pesa menos', () => {
  assert.equal(valorCoincidencia(0.86, 36), 1);
  assert.equal(valorCoincidencia(0.4, 10), 0.5);
  assert.ok(Math.abs(valorCoincidencia(0.9, 1) - 1 / 3) < 1e-9);
});

test('ventana: 1 adentro, decae afuera', () => {
  const desde = 1000, hasta = 1240;
  assert.equal(valorVentana(1100, desde, hasta), 1);
  assert.equal(valorVentana(1240 + 120, desde, hasta), 0.5);
  assert.equal(valorVentana(5000, desde, hasta), 0);
  assert.equal(valorVentana(10, null, hasta), 1); // ventana abierta por un lado
});

test('monto: 1 dentro de la tolerancia, 0 al doble de la tolerancia', () => {
  const m = { valor: 2.5, tol: 0.2 };
  assert.equal(valorMonto(2.9, m), 1);
  assert.equal(valorMonto(2.0, m), 1);
  assert.equal(valorMonto(1.5, m), 0);
  assert.ok(valorMonto(3.25, m) > 0 && valorMonto(3.25, m) < 1);
});

test('mediana con número par e impar de elementos', () => {
  assert.equal(mediana([5, 1, 3]), 3);
  assert.equal(mediana([4, 1, 3, 2]), 2.5);
  assert.equal(mediana([]), null);
});

// ---- Combinación -------------------------------------------------------------

const senalesOperador = () => ({
  wallet: W, compras: 42,
  coincidencia: { compartidos: 36, total: 42, pct: 36 / 42 },
  separacion: { medianaSeg: 4, muestras: 36, ejemplos: [] },
  objetivo: [{ mint: T, t: parsearFecha('2026-06-15 14:03:22'), invertido: 2.2, recuperado: 3 }],
});

test('una wallet coordinada con todas las señales a favor queda en confianza alta', () => {
  const pistas = pistasBase({ token: [T], desde: '2026-06-15 14:02', hasta: '2026-06-15 14:06', monto: '2.5±20%' });
  const r = puntuar(senalesOperador(), [], pistas);
  assert.equal(r.nivel, 'alta');
  assert.ok(r.puntaje >= 95, `puntaje ${r.puntaje}`);
  assert.ok(r.razones.every((x) => x.signo === '+'));
});

test('las señales sin pista no suman ni restan', () => {
  const s = senalesOperador();
  const sinVentana = puntuar(s, [], pistasBase());
  assert.ok(!sinVentana.razones.some((x) => x.senal === 'ventana' || x.senal === 'monto'));
  assert.ok(sinVentana.puntaje > 95);
});

test('el vínculo de fondeo solo suma: no tenerlo no baja el puntaje', () => {
  const pistas = pistasBase({ monto: '2.5±20%', token: [T] });
  const sin = puntuar(senalesOperador(), [], pistas);
  const conVinculo = puntuar({ ...senalesOperador(), vinculo: { transferencias: 1, sol: 10, ejemplos: [] } }, [], pistas);
  assert.ok(conVinculo.puntaje >= sin.puntaje);
  assert.ok(!sin.razones.some((x) => x.senal === 'vinculo'));
});

test('una dirección que no se parece a la pista baja el puntaje y lo explica', () => {
  const s = { ...senalesOperador(), direccion: { puntaje: 0.1, patron: { texto: '…BmQz' }, partes: [{ parte: 'sufijo', pista: 'BmQz', fragmento: 'Kx1o', cambios: ['B→K'] }] } };
  const r = puntuar(s, [], pistasBase());
  const d = r.razones.find((x) => x.senal === 'direccion');
  assert.equal(d.signo, '−');
  assert.match(d.texto, /no se parece/);
  assert.ok(r.puntaje < puntuar(senalesOperador(), [], pistasBase()).puntaje);
  // Pero no descarta por sí sola: las capturas se leen mal.
  assert.equal(r.descartada, false);
});

test('descarte: coincidencia menor al 20 %', () => {
  const s = { ...senalesOperador(), coincidencia: { compartidos: 1, total: 6, pct: 1 / 6 } };
  const r = puntuar(s, [], pistasBase());
  assert.equal(r.nivel, 'descartada');
  assert.match(r.motivosDescarte[0], /coincidencia menor al 20 %/);
});

test('descarte: separación mediana mayor a 5 minutos', () => {
  const s = { ...senalesOperador(), separacion: { medianaSeg: 4 * 3600, muestras: 10, ejemplos: [] } };
  const r = puntuar(s, [], pistasBase());
  assert.equal(r.descartada, true);
  assert.match(r.motivosDescarte.join(' '), /separación mediana mayor/);
});

test('descarte: wallet de servicio, con el motivo primero', () => {
  const r = puntuar(senalesOperador(), [{ tipo: 'relé', motivo: 'reenvía todo' }], pistasBase());
  assert.equal(r.descartada, true);
  assert.match(r.motivosDescarte[0], /^wallet de servicio \(relé\)/);
});

test('no haber comprado el token objetivo cuenta en contra de ventana y monto', () => {
  const pistas = pistasBase({ token: [T], desde: '2026-06-15 14:02', hasta: '2026-06-15 14:06', monto: '2.5' });
  const r = puntuar({ ...senalesOperador(), objetivo: [] }, [], pistas);
  assert.equal(r.razones.find((x) => x.senal === 'ventana').valor, 0);
  assert.equal(r.razones.find((x) => x.senal === 'monto').valor, 0);
});

test('sin wallets conocidas el nivel máximo es media', () => {
  const pistas = construirPistas({ token: [T], desde: '2026-06-15 14:02', hasta: '2026-06-15 14:06', monto: '2.5±20%' });
  const s = { wallet: W, compras: 5, objetivo: senalesOperador().objetivo };
  const r = puntuar(s, [], pistas);
  assert.equal(r.puntaje, 100);
  assert.equal(r.nivel, 'media');
});

test('pesos: suman 100 y la coordinación (coincidencia + separación) domina', () => {
  assert.equal(Object.values(PESOS).reduce((a, b) => a + b, 0), 100);
  assert.ok(PESOS.coincidencia + PESOS.separacion > 50);
});

// ---- De datos crudos a señales -------------------------------------------------

test('calcularSenales mide coincidencia y separación contra la base', () => {
  const op = (wallet, mint, t, sol = 1) => ({ firma: `f-${wallet}-${mint}-${t}`, t, wallet, mint, lado: 'compra', sol });
  const tk = ['A', 'B', 'C', 'D'].map((x) => x.repeat(44));
  const base = construirBase(new Map([[K, [op(K, tk[0], 100), op(K, tk[1], 200), op(K, tk[2], 300)]]]));
  const s = calcularSenales({
    wallet: W,
    operaciones: [op(W, tk[0], 104), op(W, tk[1], 206), op(W, tk[3], 900)],
    transferencias: [{ firma: 'x', t: 1, de: K, a: W, sol: 5 }],
    base, conocidas: new Set([K]), pistas: pistasBase(),
  });
  assert.deepEqual(s.coincidencia, { compartidos: 2, total: 3, pct: 2 / 3 });
  assert.equal(s.separacion.medianaSeg, 5);
  assert.equal(s.vinculo.sol, 5);
});

test('parseo de montos', () => {
  assert.deepEqual(parsearMonto('2.5±20%'), { valor: 2.5, tol: 0.2, texto: '2.5±20%' });
  assert.equal(parsearMonto('2,5+-10%').tol, 0.1);
  assert.equal(parsearMonto('3').tol, 0.15);
  const rango = parsearMonto('2-3');
  assert.equal(rango.valor, 2.5);
  assert.ok(Math.abs(rango.tol - 0.2) < 1e-9);
  assert.throws(() => parsearMonto('mucho'));
});

test('construirPistas exige un punto de partida y una ventana coherente', () => {
  assert.throws(() => construirPistas({ sufijo: ['BmQz'] }), /al menos una pista de partida/);
  assert.throws(() => construirPistas({ token: [T], desde: '2026-06-15 15:00', hasta: '2026-06-15 14:00' }), /invertida/);
  assert.equal(parsearFecha('2026-06-15 14:00', '-05:00'), parsearFecha('2026-06-15T19:00:00Z'));
});
