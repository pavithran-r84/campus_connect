/**
 * Shared batch & academic year calculation helpers.
 *
 * A class_code's leading two digits represent the admission batch
 * (e.g. "24S01" -> 2024 batch, "25S09" -> 2025 batch, "23S11" -> 2023 batch).
 * Current academic year is computed dynamically from batch + current date
 * for a 4-year undergraduate program rather than relying on a fixed stored year column.
 */

export const PROGRAM_DURATION_YEARS = 4;

/** Extract 4-digit admission batch year from a class code (e.g. "24S01" -> 2024). */
export function extractBatchFromClassCode(classCode: unknown): number | null {
  if (typeof classCode !== 'string') return null;
  const trimmed = classCode.trim().toUpperCase();
  if (!trimmed) return null;

  const fourDigit = trimmed.match(/^(\d{4})/);
  if (fourDigit) {
    const num = Number(fourDigit[1]);
    return num >= 2000 && num <= 2099 ? num : null;
  }

  const twoDigit = trimmed.match(/^(\d{2})/);
  if (twoDigit) {
    const num = 2000 + Number(twoDigit[1]);
    return num >= 2000 && num <= 2099 ? num : null;
  }

  return null;
}

/** Parse a batch value from either a 4-digit batch (2024), 2-digit batch (24), or class_code (24S01). */
export function parseBatchScope(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    if (value >= 2000 && value <= 2099) return value;
    if (value >= 10 && value <= 99) return 2000 + value;
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      return parseBatchScope(Number(trimmed));
    }
    return extractBatchFromClassCode(trimmed);
  }
  return null;
}

/**
 * Determine the starting calendar year of the current academic year.
 * Academic year transitions in June (month index 5): e.g. Dec 2026 -> 2026 (2026-27),
 * Feb 2027 -> 2026 (2026-27).
 */
export function getAcademicYearStart(date: Date = new Date()): number {
  return date.getMonth() >= 5 ? date.getFullYear() : date.getFullYear() - 1;
}

/** Format current academic year span, e.g. "2026-27". */
export function getAcademicYearLabel(date: Date = new Date()): string {
  const start = getAcademicYearStart(date);
  return `${start}-${String(start + 1).slice(-2)}`;
}

/** Return true when year_of_study (academicYearStart - batch + 1) exceeds 4 years. */
export function isBatchGraduated(
  batch: number | null | undefined,
  date: Date = new Date(),
): boolean {
  if (typeof batch !== 'number' || Number.isNaN(batch) || batch < 2000) return false;
  return getAcademicYearStart(date) - batch + 1 > PROGRAM_DURATION_YEARS;
}

/**
 * Calculate current year of study (1..4) from admission batch + current date:
 *   year_of_study = academicYearStart - batch + 1
 *
 * Clamped to minimum 1 for current/future batches.
 * Returns null when year_of_study > 4 (graduated/inactive batch).
 */
export function calculateYearFromBatch(
  batch: number | null | undefined,
  date: Date = new Date(),
): number | null {
  if (typeof batch !== 'number' || Number.isNaN(batch) || batch < 2000) return null;
  const yearOfStudy = getAcademicYearStart(date) - batch + 1;
  if (yearOfStudy > PROGRAM_DURATION_YEARS) return null;
  return Math.max(1, yearOfStudy);
}

/** Calculate current year of study directly from a class_code (e.g. "24S01"). */
export function calculateYearFromClassCode(
  classCode: unknown,
  date: Date = new Date(),
): number | null {
  const batch = extractBatchFromClassCode(classCode);
  return calculateYearFromBatch(batch, date);
}

/** Format numeric year as ordinal label (1 -> "1st Year", 2 -> "2nd Year", ...). */
export function formatOrdinalYear(year: number | null | undefined): string {
  if (typeof year !== 'number' || Number.isNaN(year) || year < 1) return '—';
  const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
  const suffix = suffixes[year] || 'th';
  return `${year}${suffix} Year`;
}

/** Format batch + calculated current academic year (e.g. "2024 Batch · 3rd Year" or "2022 Batch · Graduated"). */
export function formatBatchWithYear(
  batchOrClassCode: number | string | null | undefined,
  date: Date = new Date(),
): string {
  const batch = parseBatchScope(batchOrClassCode);
  if (!batch) return '—';
  if (isBatchGraduated(batch, date)) return `${batch} Batch · Graduated`;
  const year = calculateYearFromBatch(batch, date);
  return year ? `${batch} Batch · ${formatOrdinalYear(year)}` : `${batch} Batch`;
}
