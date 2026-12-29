// Proveedor "offline": lee un dataset local con el mismo formato que produce
// el proveedor Helius. Sirve para la demo sin clave y para repetir un análisis.
//
// Formato del dataset (JSON):
// {
//   "descripcion": "...",
//   "tokens": { "<mint>": { "simbolo": "ACT-01" } },          (opcional)
//   "operaciones":    [{ "firma", "t", "wallet", "mint", "lado": "compra"|"venta", "sol", "cantidad" }],
//   "transferencias": [{ "firma", "t", "de", "a", "sol" }]
// }

import fs from 'node:fs';

const enRango = (t, rango) => { const { desde = null, hasta = null } = rango ?? {}; return (desde === null || t >= desde) && (hasta === null || t <= hasta); };

export class ProveedorOffline {
  nombre = 'offline';

  constructor(ruta) {
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    this.descripcion = datos.descripcion || '';
    this.tokens = datos.tokens || {};
    this.operaciones = datos.operaciones || [];
    this.transferencias = datos.transferencias || [];
    this.wallets = new Set([...this.operaciones.map((o) => o.wallet), ...this.transferencias.flatMap((x) => [x.de, x.a])]);
    this.mints = new Set([...Object.keys(this.tokens), ...this.operaciones.map((o) => o.mint)]);
  }

  async verificar(direccion) {
    if (this.mints.has(direccion)) return { existe: true, tipo: 'token' };
    if (this.wallets.has(direccion)) return { existe: true, tipo: 'wallet' };
    return { existe: false, tipo: null };
  }

  universo() { return [...this.wallets, ...this.mints]; }

  simbolo(mint) { return this.tokens[mint]?.simbolo || null; }

  async operacionesDeToken(mint, rango) {
    return this.operaciones.filter((o) => o.mint === mint && enRango(o.t, rango));
  }

  async historialDeWallet(wallet, rango) {
    return {
      operaciones: this.operaciones.filter((o) => o.wallet === wallet && enRango(o.t, rango)),
      transferencias: this.transferencias.filter((x) => (x.de === wallet || x.a === wallet) && enRango(x.t, rango)),
    };
  }
}
