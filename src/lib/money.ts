/**
 * Integer-paisa (minor unit) currency utilities.
 * Never performs floating-point arithmetic on monetary values.
 * 1 BDT = 100 paisa.
 */

const BDT_INTL = new Intl.NumberFormat('en-BD', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format integer paisa as Bangladeshi Taka string, e.g. 143600 -> "৳1,436.00", -560 -> "-৳5.60".
 */
export function formatBdt(paisa: number): string {
  if (!Number.isFinite(paisa)) {
    throw new Error(`Invalid paisa value: ${paisa}`);
  }
  const rounded = Math.trunc(paisa);
  const sign = rounded < 0 ? '-' : '';
  const absPaisa = Math.abs(rounded);
  const whole = Math.floor(absPaisa / 100);
  const frac = absPaisa % 100;
  // Format whole part with standard grouping, then append 2-digit fractional paisa
  const wholeStr = BDT_INTL.format(whole).split('.')[0];
  return `${sign}৳${wholeStr}.${String(frac).padStart(2, '0')}`;
}

/**
 * Compact BDT format for chat & notifications: drops ".00" when exact taka (e.g. 500000 -> "৳5,000").
 */
export function formatBdtShort(paisa: number): string {
  const rounded = Math.trunc(paisa);
  const sign = rounded < 0 ? '-' : '';
  const absPaisa = Math.abs(rounded);
  const whole = Math.floor(absPaisa / 100);
  const frac = absPaisa % 100;
  const wholeStr = BDT_INTL.format(whole).split('.')[0];
  if (frac === 0) return `${sign}৳${wholeStr}`;
  return `${sign}৳${wholeStr}.${String(frac).padStart(2, '0')}`;
}

/**
 * Parse a decimal BDT input string (e.g. "1436.50" or "250") strictly into integer paisa
 * using string manipulation (zero floating-point multiplication).
 */
export function parseBdtToPaisa(input: string): number {
  const cleaned = input.trim().replace(/,/g, '').replace(/^৳/, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid BDT amount "${input}". Use up to 2 decimal places.`);
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const paisa = Number.parseInt(wholePart, 10) * 100 + Number.parseInt(paddedFrac, 10);
  if (!Number.isSafeInteger(paisa)) {
    throw new Error('Amount exceeds safe integer range.');
  }
  return negative ? -paisa : paisa;
}

/**
 * Format integer milli-units (1000 = 1.0 meal) cleanly.
 */
export function formatMealUnits(milliUnits: number): string {
  const whole = Math.trunc(milliUnits / 1000);
  const rem = Math.abs(milliUnits % 1000);
  if (rem === 0) return String(whole);
  const dec = String(rem).padStart(3, '0').replace(/0+$/, '');
  return `${whole}.${dec}`;
}

export function sumInt(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    total += Math.trunc(v);
  }
  return total;
}
