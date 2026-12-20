/**
 * Integer centavos & basis-points currency helpers.
 * 100 centavos = ₱1.00
 * 10000 bps = 100.00% (or 1.00x multiplier)
 */

export function pesosToCentavos(pesos: number): number {
  if (!Number.isFinite(pesos)) return 0;
  return Math.round(pesos * 100);
}

export function centavosToPesos(centavos: number): number {
  return centavos / 100;
}

export function applyBps(amountCentavos: number, bps: number): number {
  return Math.round((amountCentavos * bps) / 10000);
}

export function formatPeso(
  centavos: number,
  options: { showDecimals?: boolean } = {}
): string {
  const { showDecimals = false } = options;
  const negative = centavos < 0;
  const absPesos = Math.abs(centavos) / 100;
  const formatted = absPesos.toLocaleString('en-PH', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  });
  return `${negative ? '-' : ''}₱${formatted}`;
}

export function formatBpsPercent(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}
