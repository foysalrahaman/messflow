import { describe, expect, it } from 'vitest';
import { formatBdt, formatMealUnits, parseBdtToPaisa, sumInt } from '@/lib/money';

describe('money utilities (integer paisa)', () => {
  it('parses decimal BDT strings into exact integer paisa without float drift', () => {
    expect(parseBdtToPaisa('0')).toBe(0);
    expect(parseBdtToPaisa('19.99')).toBe(1999);
    expect(parseBdtToPaisa('1,436.50')).toBe(143650);
    expect(parseBdtToPaisa('৳250.5')).toBe(25050);
    expect(parseBdtToPaisa('-5.60')).toBe(-560);
  });

  it('rejects malformed or >2 decimal currency strings', () => {
    expect(() => parseBdtToPaisa('12.345')).toThrow();
    expect(() => parseBdtToPaisa('abc')).toThrow();
    expect(() => parseBdtToPaisa('')).toThrow();
  });

  it('formats integer paisa as BDT strings', () => {
    expect(formatBdt(0)).toBe('৳0.00');
    expect(formatBdt(143600)).toBe('৳1,436.00');
    expect(formatBdt(-560)).toBe('-৳5.60');
    expect(formatBdt(5)).toBe('৳0.05');
  });

  it('formats meal milli-units and sums integer arrays', () => {
    expect(formatMealUnits(1000)).toBe('1');
    expect(formatMealUnits(1500)).toBe('1.5');
    expect(formatMealUnits(500)).toBe('0.5');
    expect(sumInt([100, 250, -50])).toBe(300);
  });
});
