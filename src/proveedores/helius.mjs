// Proveedor Helius: historial público de Solana vía la Enhanced Transactions API
// (https://docs.helius.dev). Solo lectura: no firma ni envía transacciones.
//
// La clave se toma de la variable de entorno HELIUS_API_KEY y nunca se imprime.

const WSOL = 'So11111111111111111111111111111111111111112';
const LAMPORTS = 1e9;
const POLVO_SOL = 0.001; // transferencias menores se ignoran (comisiones, rentas)

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Convierte una transacción "enhanced" de Helius en operaciones (compra/venta
 * de un token contra SOL) y transferencias de SOL, para todas las wallets que
 * participan. El criterio es contable: si el saldo del token sube y el de SOL
 * baja, es una compra; al revés, una venta. Funciona con cualquier DEX.
 */
export function normalizarTransaccion(tx) {
  const operaciones = [], transferencias = [];
  if (!tx || tx.transactionError) return { operaciones, transferencias };
  const firma = tx.signature, t = tx.timestamp;

  const sol = new Map();      // wallet -> delta de SOL (nativo + WSOL)
  const tokens = new Map();   // wallet -> Map(mint -> delta)
  const suma = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const cuenta of tx.accountData || []) {
    if (cuenta.nativeBalanceChange) suma(sol, cuenta.account, cuenta.nativeBalanceChange / LAMPORTS);
    for (const c of cuenta.tokenBalanceChanges || []) {
      const dec = c.rawTokenAmount?.decimals ?? 0;
      const cant = Number(c.rawTokenAmount?.tokenAmount || 0) / 10 ** dec;
      if (!c.userAccount || !cant) continue;
      if (c.mint === WSOL) { suma(sol, c.userAccount, cant); continue; }
      if (!tokens.has(c.userAccount)) tokens.set(c.userAccount, new Map());
      suma(tokens.get(c.userAccount), c.mint, cant);
    }
  }
  for (const [wallet, porMint] of tokens) {
    const dSol = sol.get(wallet) || 0;
    const movidos = [...porMint].filter(([, v]) => Math.abs(v) > 1e-12);
    for (const [mint, cantidad] of movidos) {
      const parte = dSol / movidos.length;
      if (cantidad > 0 && parte < 0) operaciones.push({ firma, t, wallet, mint, lado: 'compra', sol: -parte, cantidad });
      else if (cantidad < 0 && parte > 0) operaciones.push({ firma, t, wallet, mint, lado: 'venta', sol: parte, cantidad: -cantidad });
    }
  }
  for (const nt of tx.nativeTransfers || []) {
    const monto = (nt.amount || 0) / LAMPORTS;
    if (monto < POLVO_SOL || !nt.fromUserAccount || !nt.toUserAccount || nt.fromUserAccount === nt.toUserAccount) continue;
    transferencias.push({ firma, t, de: nt.fromUserAccount, a: nt.toUserAccount, sol: monto });
  }
  return { operaciones, transferencias };
}

export class ProveedorHelius {
  nombre = 'helius';

  constructor({ apiKey = process.env.HELIUS_API_KEY, maxPaginas = 10, pausaMs = 120, fetchImpl = globalThis.fetch } = {}) {
    if (!apiKey) throw new Error('Falta HELIUS_API_KEY (defínala en el entorno o en .env; ver .env.example)');
    this.clave = apiKey;
    this.maxPaginas = maxPaginas;
    this.pausaMs = pausaMs;
    this.fetch = fetchImpl;
    this.registro = { operaciones: new Map(), transferencias: new Map() }; // para --guardar-dataset
  }

  async #pedir(url, init) {
    for (let intento = 0; intento < 6; intento++) {
      const r = await this.fetch(url, init);
      if (r.ok) return r.json();
      if (r.status === 401 || r.status === 403) throw new Error('Helius rechazó la clave (HTTP ' + r.status + ')');
      if (r.status === 429 || r.status >= 500) { await esperar(1200 * (intento + 1)); continue; }
      throw new Error(`Helius respondió HTTP ${r.status}`);
    }
    throw new Error('Helius: límite de peticiones persistente, intente más tarde');
  }

  #rpc(metodo, params) {
    const url = new URL('https://mainnet.helius-rpc.com/');
    url.searchParams.set('api-key', this.clave);
    return this.#pedir(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: metodo, params }) });
  }

  /** Recorre el historial de una dirección (más reciente primero) hasta salir del rango. */
  async #transacciones(direccion, rango) {
    const { desde = null, hasta = null } = rango ?? {};
    const salida = [];
    let antes = null;
    for (let pagina = 0; pagina < this.maxPaginas; pagina++) {
      const url = new URL(`https://api.helius.xyz/v0/addresses/${direccion}/transactions`);
      url.searchParams.set('api-key', this.clave);
      url.searchParams.set('limit', '100');
      if (antes) url.searchParams.set('before', antes);
      const lote = await this.#pedir(url);
      if (!Array.isArray(lote) || !lote.length) break;
      for (const tx of lote) {
        if (hasta !== null && tx.timestamp > hasta) continue;
        if (desde !== null && tx.timestamp < desde) continue;
        salida.push(tx);
      }
      antes = lote[lote.length - 1].signature;
      if (desde !== null && lote[lote.length - 1].timestamp < desde) break;
      await esperar(this.pausaMs);
    }
    return salida;
  }

  #normalizarYRegistrar(txs) {
    const ops = [], trs = [];
    for (const tx of txs) {
      const n = normalizarTransaccion(tx);
      for (const o of n.operaciones) { ops.push(o); this.registro.operaciones.set(`${o.firma}|${o.wallet}|${o.mint}`, o); }
      for (const x of n.transferencias) { trs.push(x); this.registro.transferencias.set(`${x.firma}|${x.de}|${x.a}|${x.sol}`, x); }
    }
    return { ops, trs };
  }

  /** Verifica on-chain que la dirección existe y tiene actividad (lección: las capturas se leen mal). */
  async verificar(direccion) {
    const firmas = await this.#rpc('getSignaturesForAddress', [direccion, { limit: 1 }]);
    if (firmas.error) return { existe: false, tipo: null, motivo: firmas.error.message };
    if (!firmas.result?.length) return { existe: false, tipo: null };
    const info = await this.#rpc('getAccountInfo', [direccion, { encoding: 'jsonParsed' }]);
    const tipo = info.result?.value?.data?.parsed?.type === 'mint' ? 'token' : 'wallet';
    return { existe: true, tipo };
  }

  simbolo() { return null; }

  async operacionesDeToken(mint, rango) {
    const { ops } = this.#normalizarYRegistrar(await this.#transacciones(mint, rango));
    return ops.filter((o) => o.mint === mint);
  }

  async historialDeWallet(wallet, rango) {
    const { ops, trs } = this.#normalizarYRegistrar(await this.#transacciones(wallet, rango));
    return {
      operaciones: ops.filter((o) => o.wallet === wallet),
      transferencias: trs.filter((x) => x.de === wallet || x.a === wallet),
    };
  }

  /** Lo descargado, en el formato del proveedor offline (para repetir el análisis sin red). */
  exportarDataset() {
    return {
      descripcion: `Descargado de Helius el ${new Date().toISOString()}`,
      operaciones: [...this.registro.operaciones.values()],
      transferencias: [...this.registro.transferencias.values()],
    };
  }
}
