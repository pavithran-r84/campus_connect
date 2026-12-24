/**
 * Single source of truth for Campus Connect weekly schedule days and period timings.
 *
 * The backend timetable parser emits day_of_week = 1..5 (Monday..Friday)
 * and period_number = 1..8. All frontend display times and day labels
 * derive from this configuration.
 */

export interface DayConfig {
  day_of_week: number; // 1 = Monday .. 5 = Friday
  name: string;
  short: string;
}

export interface PeriodSlot {
  period: number;
  start: string;
  end: string;
  timeRange: string;
  label: string;
}

export const SCHEDULE_DAYS: readonly DayConfig[] = [
  { day_of_week: 1, name: 'Monday', short: 'Mon' },
  { day_of_week: 2, name: 'Tuesday', short: 'Tue' },
  { day_of_week: 3, name: 'Wednesday', short: 'Wed' },
  { day_of_week: 4, name: 'Thursday', short: 'Thu' },
  { day_of_week: 5, name: 'Friday', short: 'Fri' },
] as const;

export const DAYS_OF_WEEK: readonly string[] = SCHEDULE_DAYS.map((d) => d.name);

const RAW_PERIODS: ReadonlyArray<readonly [number, string, string]> = [
  [1, '09:00', '09:50'],
  [2, '10:00', '10:50'],
  [3, '11:00', '11:50'],
  [4, '12:00', '12:50'],
  [5, '13:00', '13:50'],
  [6, '14:00', '14:50'],
  [7, '15:00', '15:50'],
  [8, '16:00', '16:50'],
];

export const PERIOD_SLOTS: readonly PeriodSlot[] = RAW_PERIODS.map(([period, start, end]) => ({
  period,
  start,
  end,
  timeRange: `${start}-${end}`,
  label: `Period ${period} (${start}-${end})`,
}));

/** Resolve weekday name from parser/DB day_of_week (1 = Monday .. 5 = Friday). */
export function getDayName(dayOfWeek: number | string | null | undefined): string {
  const num = typeof dayOfWeek === 'string' ? Number(dayOfWeek) : dayOfWeek;
  if (typeof num !== 'number' || Number.isNaN(num)) return '';
  return SCHEDULE_DAYS.find((d) => d.day_of_week === num)?.name ?? '';
}

/** Resolve period slot metadata from period_number (1..8). */
export function getPeriodSlot(periodNumber: number | string | null | undefined): PeriodSlot | undefined {
  const num = typeof periodNumber === 'string' ? Number(periodNumber) : periodNumber;
  if (typeof num !== 'number' || Number.isNaN(num)) return undefined;
  return PERIOD_SLOTS.find((s) => s.period === num);
}

/** Format display time range using PERIOD_SLOTS when periodNumber is valid, otherwise fallback times. */
export function formatPeriodRange(
  periodNumber: number | string | null | undefined,
  fallbackStart?: string | null,
  fallbackEnd?: string | null,
): string {
  const slot = getPeriodSlot(periodNumber);
  if (slot) return slot.timeRange;
  const start = String(fallbackStart || '').slice(0, 5);
  const end = String(fallbackEnd || '').slice(0, 5);
  if (start && end) return `${start}-${end}`;
  return start || end || '—';
}
