import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarTransaccion, ProveedorHelius } from '../src/proveedores/helius.mjs';

const WSOL = 'So11111111111111111111111111111111111111112';
const COMPRADOR = 'BuyrHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGKx1o';
const VENDEDOR = 'SeLrHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGKx1o';
const MINT = 'MintHHdTy8WCXbMNJG9xNWibrhnTMCmm4csRjqGx2zQ';

// Transacción con la forma de la Enhanced Transactions API (datos inventados).
const tx = {
  signature: 'firma-de-prueba-1',
  timestamp: 1781550000,
  accountData: [
    { account: COMPRADOR, nativeBalanceChange: -2_500_000_000, tokenBalanceChanges: [{ userAccount: COMPRADOR, mint: MINT, rawTokenAmount: { tokenAmount: '1000000000', decimals: 6 } }] },
    { account: VENDEDOR, nativeBalanceChange: 0, tokenBalanceChanges: [
      { userAccount: VENDEDOR, mint: MINT, rawTokenAmount: { tokenAmount: '-500000000', decimals: 6 } },
      { userAccount: VENDEDOR, mint: WSOL, rawTokenAmount: { tokenAmount: '1200000000', decimals: 9 } },
    ] },
  ],
  nativeTransfers: [
    { fromUserAccount: COMPRADOR, toUserAccount: VENDEDOR, amount: 3_000_000_000 },
    { fromUserAccount: COMPRADOR, toUserAccount: VENDEDOR, amount: 5000 }, // comisión: se ignora
  ],
};

test('normaliza compras, ventas (incluido WSOL) y transferencias', () => {
  const { operaciones, transferencias } = normalizarTransaccion(tx);
  const compra = operaciones.find((o) => o.wallet === COMPRADOR);
  const venta = operaciones.find((o) => o.wallet === VENDEDOR);
  assert.equal(compra.lado, 'compra');
  assert.equal(compra.sol, 2.5);
  assert.equal(compra.cantidad, 1000);
  assert.equal(venta.lado, 'venta');
  assert.equal(venta.sol, 1.2);
  assert.equal(transferencias.length, 1);
  assert.equal(transferencias[0].sol, 3);
});

test('las transacciones fallidas no generan operaciones', () => {
  const r = normalizarTransaccion({ ...tx, transactionError: { error: 'x' } });
  assert.equal(r.operaciones.length, 0);
});

test('sin HELIUS_API_KEY el proveedor no arranca', () => {
  assert.throws(() => new ProveedorHelius({ apiKey: '' }), /HELIUS_API_KEY/);
});

test('el proveedor pagina, filtra por rango y no expone la clave en los errores', async () => {
  const pedidas = [];
  const fetchFalso = async (url) => {
    pedidas.push(String(url));
    const pagina = pedidas.length === 1 ? [tx, { ...tx, signature: 'vieja', timestamp: 1 }] : [];
    return { ok: true, status: 200, json: async () => pagina };
  };
  const p = new ProveedorHelius({ apiKey: 'clave-ficticia', fetchImpl: fetchFalso, pausaMs: 0 });
  const ops = await p.operacionesDeToken(MINT, { desde: 1781549000, hasta: 1781551000 });
  assert.equal(ops.length, 2);              // compra + venta del mismo mint; la "vieja" quedó fuera
  assert.equal(pedidas.length, 1);          // la página ya salió del rango: no pide más
  assert.match(pedidas[0], /\/v0\/addresses\/MintHH/);

  const p401 = new ProveedorHelius({ apiKey: 'clave-ficticia', fetchImpl: async () => ({ ok: false, status: 401 }), pausaMs: 0 });
  await assert.rejects(p401.operacionesDeToken(MINT, null), (e) => !e.message.includes('clave-ficticia'));
});
