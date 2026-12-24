import { describe, expect, it } from 'vitest';
import {
  calculateYearFromBatch,
  calculateYearFromClassCode,
  extractBatchFromClassCode,
  formatBatchWithYear,
  formatOrdinalYear,
  getAcademicYearLabel,
  isBatchGraduated,
  parseBatchScope,
} from './batchUtils';

describe('batchUtils single source of truth', () => {
  const dec2026 = new Date('2026-12-02T09:00:00Z');
  const feb2027 = new Date('2027-02-15T09:00:00Z');

  it('extracts admission batch from class_code leading digits', () => {
    expect(extractBatchFromClassCode('24S01')).toBe(2024);
    expect(extractBatchFromClassCode('25S09')).toBe(2025);
    expect(extractBatchFromClassCode('23S11')).toBe(2023);
    expect(extractBatchFromClassCode('2024S01')).toBe(2024);
    expect(extractBatchFromClassCode('CSE-A')).toBeNull();
    expect(extractBatchFromClassCode('')).toBeNull();
  });

  it('parses batch scope cleanly and rejects 1-4 year integers', () => {
    expect(parseBatchScope(2024)).toBe(2024);
    expect(parseBatchScope('24')).toBe(2024);
    expect(parseBatchScope('25S01')).toBe(2025);
    expect(parseBatchScope(3)).toBeNull();
    expect(parseBatchScope('3')).toBeNull();
  });

  it('calculates study year (1..4) in 2026-27 across current, active, and graduated batches', () => {
    expect(getAcademicYearLabel(dec2026)).toBe('2026-27');
    expect(getAcademicYearLabel(feb2027)).toBe('2026-27');

    // Future / current batch -> clamped to 1st year
    expect(calculateYearFromBatch(2027, dec2026)).toBe(1);
    expect(calculateYearFromBatch(2026, dec2026)).toBe(1);
    expect(isBatchGraduated(2026, dec2026)).toBe(false);

    // One year old -> 2nd year
    expect(calculateYearFromBatch(2025, dec2026)).toBe(2);
    expect(isBatchGraduated(2025, dec2026)).toBe(false);

    // Two years old -> 3rd year (2024 in 2026-27)
    expect(calculateYearFromBatch(2024, dec2026)).toBe(3);
    expect(calculateYearFromBatch(2024, feb2027)).toBe(3);
    expect(calculateYearFromClassCode('24S01', dec2026)).toBe(3);
    expect(isBatchGraduated(2024, dec2026)).toBe(false);

    // Three years old -> 4th year (final year)
    expect(calculateYearFromBatch(2023, dec2026)).toBe(4);
    expect(isBatchGraduated(2023, dec2026)).toBe(false);

    // Four+ years old -> graduated (year_of_study > 4, returns null and marks graduated)
    expect(calculateYearFromBatch(2022, dec2026)).toBeNull();
    expect(calculateYearFromBatch(2021, dec2026)).toBeNull();
    expect(isBatchGraduated(2022, dec2026)).toBe(true);
    expect(isBatchGraduated(2021, dec2026)).toBe(true);

    expect(formatOrdinalYear(3)).toBe('3rd Year');
    expect(formatBatchWithYear('24S01', dec2026)).toBe('2024 Batch · 3rd Year');
    expect(formatBatchWithYear('22S01', dec2026)).toBe('2022 Batch · Graduated');
  });
});
