import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coincidirSufijo, coincidirPrefijo, similitud, parsearPatron, evaluarDireccion,
  esDireccionValida, sugerirParecidas, costeSustitucion,
} from '../src/difuso.mjs';

// Direcciones inventadas para las pruebas.
const DIR = 'Vhoc9cZ64XGbseiooJRVzwHQQTBseJnAYgS2xpPR8mQz';

test('sufijo exacto vale 1', () => {
  const r = coincidirSufijo(DIR, '8mQz');
  assert.equal(r.puntaje, 1);
  assert.deepEqual(r.cambios, []);
});

test('8 leído como B: penalización pequeña y explicada', () => {
  const r = coincidirSufijo(DIR, 'BmQz');
  assert.ok(r.puntaje > 0.9 && r.puntaje < 1, `puntaje ${r.puntaje}`);
  assert.deepEqual(r.cambios, ['B→8']);
});

test('l/1, 0/O e I/1 se tratan como parecidos', () => {
  assert.ok(coincidirSufijo('x'.repeat(40) + 'Kx1o', 'Kxlo').puntaje > 0.9);
  assert.ok(coincidirPrefijo('O9dw' + 'x'.repeat(40), '09dw').puntaje > 0.9);
  assert.ok(coincidirPrefijo('1Abc' + 'x'.repeat(40), 'IAbc').puntaje > 0.9);
});

test('un carácter distinto cuesta más que uno parecido', () => {
  assert.ok(costeSustitucion('8', 'B') < costeSustitucion('a', 'A'));
  assert.ok(costeSustitucion('a', 'A') < costeSustitucion('8', 'x'));
  const parecido = coincidirSufijo(DIR, 'BmQz').puntaje;
  const distinto = coincidirSufijo(DIR, 'xmQz').puntaje;
  assert.ok(parecido > distinto);
});

test('transposición de dos caracteres vecinos', () => {
  const r = coincidirSufijo(DIR, 'm8Qz');
  assert.equal(r.puntaje, 0.875);
  assert.deepEqual(r.cambios, ['m8→8m']);
});

test('tolera que el panel corte un carácter de más o de menos', () => {
  // La pista trae un carácter extra al inicio: el largo n+1 no debe castigarla de más.
  const r = coincidirSufijo(DIR, 'R8mQz');
  assert.equal(r.puntaje, 1);
  assert.equal(r.fragmento, 'R8mQz');
});

test('una pista sin relación da puntaje bajo', () => {
  assert.ok(coincidirSufijo(DIR, 'Tk7w').puntaje < 0.3);
  assert.equal(similitud('', 'abc'), 0);
});

test('patrón conjunto prefijo…sufijo', () => {
  assert.deepEqual(parsearPatron('4kQm…7vRe'), { texto: '4kQm…7vRe', prefijo: '4kQm', sufijo: '7vRe' });
  assert.deepEqual(parsearPatron('4kQm...7vRe'), { texto: '4kQm...7vRe', prefijo: '4kQm', sufijo: '7vRe' });
  assert.throws(() => parsearPatron('4kQm7vRe'));
});

test('evaluarDireccion toma el mejor de varios patrones y promedia prefijo y sufijo', () => {
  const dir = '4kQn' + 'x'.repeat(36) + '7vRe';
  const r = evaluarDireccion(dir, [{ texto: '…BmQz', sufijo: 'BmQz' }, parsearPatron('4kQm…7vRe')]);
  assert.equal(r.patron.texto, '4kQm…7vRe');
  assert.ok(r.puntaje > 0.9 && r.puntaje < 1);
  // Mismo sufijo pero prefijo distinto: el patrón conjunto baja.
  const otro = evaluarDireccion('5eJs' + 'x'.repeat(36) + '7vRe', [parsearPatron('4kQm…7vRe')]);
  assert.ok(otro.puntaje < 0.75, `puntaje ${otro.puntaje}`);
});

test('validación base58: rechaza 0, O, I, l y largos imposibles', () => {
  assert.ok(esDireccionValida(DIR));
  assert.ok(!esDireccionValida(DIR.slice(0, 40) + '0OIl'));
  assert.ok(!esDireccionValida('abc'));
});

test('sugiere la dirección real cuando se leyó mal de una captura', () => {
  const universo = [DIR, 'y74wgHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGKx1o'];
  const mal = DIR.replace('8mQz', 'BmQz').replace('Vhoc', 'Vh0c');
  const [primera] = sugerirParecidas(mal, universo);
  assert.equal(primera.direccion, DIR);
});
