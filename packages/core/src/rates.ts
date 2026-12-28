/**
 * Rates are stored as integer parts-per-million of 1 (ppm).
 * 4.5% = 0.045 = 45_000 ppm. 7.25% = 72_500 ppm. 4.125% = 41_250 ppm.
 * Integers keep rates exact in the database and in comparisons.
 */
export type RatePpm = number;

export function percentToPpm(percent: number): RatePpm {
  return Math.round(percent * 10_000);
}

export function ppmToPercent(ppm: RatePpm): number {
  return ppm / 10_000;
}

export function ppmToFraction(ppm: RatePpm): number {
  return ppm / 1_000_000;
}

export function formatRate(ppm: RatePpm | null | undefined, decimals = 2): string {
  if (ppm == null) return '—';
  return `${ppmToPercent(ppm).toFixed(decimals)}%`;
}
