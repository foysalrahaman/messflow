import { describe, expect, it } from 'vitest';
import {
  getDaysInMonth,
  getMonthDates,
  getMonthStartEnd,
  isLeapYear,
  shiftMonthId,
} from '@/lib/calendar';

describe('calendar engine', () => {
  it('detects leap years and February lengths accurately', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);

    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getDaysInMonth(2026, 7)).toBe(31);
    expect(getDaysInMonth(2026, 9)).toBe(30);
  });

  it('computes exact start/end dates and weekdays matching real calendar', () => {
    expect(getMonthStartEnd('2024-02')).toEqual({
      startDate: '2024-02-01',
      endDate: '2024-02-29',
      days: 29,
    });

    const july = getMonthDates('2026-07');
    expect(july).toHaveLength(31);
    expect(july[0].weekday).toBe('Wednesday');
    expect(july[30].date).toBe('2026-07-31');

    const august = getMonthDates('2026-08');
    expect(august).toHaveLength(31);
    expect(august[0].weekday).toBe('Saturday');
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonthId('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthId('2026-01', -1)).toBe('2025-12');
  });
});
