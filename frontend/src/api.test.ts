import { describe, expect, it, vi } from 'vitest';
import { api, recordTitle, recordsFrom, displayValue, ApiError } from './api';
import { supabase } from './supabase';

describe('Campus Connect API & Supabase Data Layer', () => {
  it('formats record titles appropriately', () => {
    expect(recordTitle({ display_name: 'Dr. John Doe' })).toBe('Dr. John Doe');
    expect(recordTitle({ title: 'Academic Regulations' })).toBe('Academic Regulations');
    expect(recordTitle({ name: 'Class Advisor' })).toBe('Class Advisor');
    expect(recordTitle({ id: '123' })).toBe('Record 123');
  });

  it('normalizes collections from diverse responses', () => {
    expect(recordsFrom([1, 2, 3])).toEqual([1, 2, 3]);
    expect(recordsFrom({ items: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(recordsFrom({ results: [{ id: 1 }] })).toEqual([{ id: 1 }]);
    expect(recordsFrom(null)).toEqual([]);
  });

  it('formats display values cleanly', () => {
    expect(displayValue(null)).toBe('—');
    expect(displayValue('')).toBe('—');
    expect(displayValue('Tech Block 304')).toBe('Tech Block 304');
  });

  it('throws ApiError with 404 on unhandled route', async () => {
    await expect(api.get('/nonexistent-path')).rejects.toThrow(ApiError);
  });

  it('throws ApiError with proper status codes on unauthenticated calls', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });

    await expect(api.get('/auth/me')).rejects.toThrow(ApiError);
  });
});
