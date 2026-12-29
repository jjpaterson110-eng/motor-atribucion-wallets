// Detección de wallets de servicio.
//
// Lección del caso real: los "hubs" de fondeo que parecían conectar a todo el
// grupo eran wallets de servicio (relés de la plataforma de ejecución,
// exchanges, repartidores). Si no se excluyen, cualquier cliente del mismo
// servicio aparece como "relacionado" y la atribución se contamina.

export const UMBRALES_SERVICIO = {
  exchangeSolMovido: 1000,     // SOL que entra + sale en la muestra
  exchangeContrapartes: 50,    // contrapartes distintas en la muestra
  releMinTransferencias: 3,
  releProporcion: 0.8,         // de lo que entra, cuánto sale igual enseguida
  releVentanaSeg: 120,
  releTolerancia: 0.02,        // diferencia de monto aceptada (comisiones)
  releMaxDestinos: 2,          // contraparte 1:1 exclusiva
  repartidorMinDestinos: 15,
  repartidorMaxFuentes: 3,
  repartidorMaxCompras: 2,
};

/**
 * @param {string} wallet
 * @param {{compras:number, transferencias:Array<{t:number,de:string,a:string,sol:number}>}} datos
 * @returns {Array<{tipo:string, motivo:string}>} vacío si parece una wallet operativa normal
 */
export function detectarServicio(wallet, { compras, transferencias }, u = UMBRALES_SERVICIO) {
  const etiquetas = [];
  const entra = transferencias.filter((x) => x.a === wallet);
  const sale = transferencias.filter((x) => x.de === wallet);
  const destinos = new Set(sale.map((x) => x.a));
  const fuentes = new Set(entra.map((x) => x.de));
  const contrapartes = new Set([...destinos, ...fuentes]);
  const movido = [...entra, ...sale].reduce((s, x) => s + x.sol, 0);

  // Relé: todo lo que entra sale casi igual, en segundos, hacia una sola contraparte.
  if (entra.length >= u.releMinTransferencias) {
    const usadas = new Set();
    let emparejadas = 0;
    for (const e of entra) {
      const idx = sale.findIndex((s, k) => !usadas.has(k) && s.t >= e.t && s.t - e.t <= u.releVentanaSeg
        && Math.abs(s.sol - e.sol) <= e.sol * u.releTolerancia);
      if (idx >= 0) { usadas.add(idx); emparejadas++; }
    }
    const prop = emparejadas / entra.length;
    if (prop >= u.releProporcion && destinos.size <= u.releMaxDestinos) {
      etiquetas.push({
        tipo: 'relé',
        motivo: `reenvía el ${Math.round(prop * 100)} % de lo que recibe, en menos de ${u.releVentanaSeg} s, a ${destinos.size === 1 ? 'una única contraparte' : `${destinos.size} contrapartes exclusivas`}`,
      });
    }
  }

  // Exchange / custodio: volumen o número de contrapartes fuera de escala.
  if (movido >= u.exchangeSolMovido || contrapartes.size >= u.exchangeContrapartes) {
    etiquetas.push({
      tipo: 'exchange',
      motivo: `mueve ${Math.round(movido).toLocaleString('es-CO')} SOL con ${contrapartes.size} contrapartes distintas en la muestra`,
    });
  }

  // Repartidor: una o pocas fuentes, muchos destinos, casi sin operar.
  if (destinos.size >= u.repartidorMinDestinos && fuentes.size <= u.repartidorMaxFuentes && compras <= u.repartidorMaxCompras) {
    etiquetas.push({ tipo: 'repartidor', motivo: `reparte SOL a ${destinos.size} destinos desde ${fuentes.size} fuente(s)` });
  }

  // Infraestructura: no compra nada por cuenta propia (si no encajó en un tipo más específico).
  if (compras === 0 && !etiquetas.length) {
    etiquetas.push({ tipo: 'infraestructura', motivo: 'no tiene compras propias' });
  }
  return etiquetas;
}
