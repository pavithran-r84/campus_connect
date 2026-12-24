import { describe, expect, it } from 'vitest';
import {
  DAYS_OF_WEEK,
  PERIOD_SLOTS,
  SCHEDULE_DAYS,
  formatPeriodRange,
  getDayName,
  getPeriodSlot,
} from './scheduleConfig';

describe('scheduleConfig single source of truth', () => {
  it('defines Monday to Friday only (5 days, no Saturday)', () => {
    expect(SCHEDULE_DAYS).toHaveLength(5);
    expect(DAYS_OF_WEEK).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
    expect(SCHEDULE_DAYS.map((d) => d.day_of_week)).toEqual([1, 2, 3, 4, 5]);
    expect(DAYS_OF_WEEK).not.toContain('Saturday');
  });

  it('defines 8 periods with exact 50-minute slots and 10-minute gaps', () => {
    expect(PERIOD_SLOTS).toHaveLength(8);
    expect(PERIOD_SLOTS.map((p) => `${p.period}:${p.start}-${p.end}`)).toEqual([
      '1:09:00-09:50',
      '2:10:00-10:50',
      '3:11:00-11:50',
      '4:12:00-12:50',
      '5:13:00-13:50',
      '6:14:00-14:50',
      '7:15:00-15:50',
      '8:16:00-16:50',
    ]);
  });

  it('maps parser day_of_week (1..5) and period_number (1..8) accurately', () => {
    expect(getDayName(1)).toBe('Monday');
    expect(getDayName(5)).toBe('Friday');
    expect(getDayName(6)).toBe('');
    expect(getDayName(0)).toBe('');

    expect(getPeriodSlot(1)?.timeRange).toBe('09:00-09:50');
    expect(getPeriodSlot(8)?.timeRange).toBe('16:00-16:50');
    expect(getPeriodSlot(9)).toBeUndefined();

    // Overrides raw parser 1-hour DB time with canonical display mapping
    expect(formatPeriodRange(2, '10:00', '11:00')).toBe('10:00-10:50');
  });
});
