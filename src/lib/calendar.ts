/**
 * Calendar-accurate date and month helpers.
 * Handles 28/29/30/31-day months and leap years automatically without hardcoding.
 */

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function parseMonthId(monthId: string): { year: number; month: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthId);
  if (!match) {
    throw new Error(`Invalid monthId "${monthId}". Expected YYYY-MM.`);
  }
  return {
    year: Number.parseInt(match[1], 10),
    month: Number.parseInt(match[2], 10),
  };
}

export function formatMonthId(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Exact number of calendar days in (year, month 1..12).
 */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthStartEnd(monthId: string): { startDate: string; endDate: string; days: number } {
  const { year, month } = parseMonthId(monthId);
  const days = getDaysInMonth(year, month);
  const startDate = `${monthId}-01`;
  const endDate = `${monthId}-${String(days).padStart(2, '0')}`;
  return { startDate, endDate, days };
}

export interface CalendarDay {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  weekday: string;
  shortWeekday: string;
  isWeekend: boolean; // Fri or Sat in Bangladesh context, or Sat/Sun? We'll mark Friday as Jumu'ah highlight cleanly
}

export function getMonthDates(monthId: string): CalendarDay[] {
  const { year, month } = parseMonthId(monthId);
  const days = getDaysInMonth(year, month);
  const result: CalendarDay[] = [];
  for (let d = 1; d <= days; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d));
    const dayIdx = dt.getUTCDay();
    const weekday = WEEKDAY_NAMES[dayIdx];
    result.push({
      date: `${monthId}-${String(d).padStart(2, '0')}`,
      dayOfMonth: d,
      weekday,
      shortWeekday: weekday.slice(0, 3),
      isWeekend: dayIdx === 5 || dayIdx === 6,
    });
  }
  return result;
}

export function formatMonthLabel(monthId: string): string {
  const { year, month } = parseMonthId(monthId);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

export function shiftMonthId(monthId: string, deltaMonths: number): string {
  const { year, month } = parseMonthId(monthId);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return formatMonthId(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
}

export function getCurrentMonthId(now: Date = new Date()): string {
  return formatMonthId(now.getFullYear(), now.getMonth() + 1);
}
