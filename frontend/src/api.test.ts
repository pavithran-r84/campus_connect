import { describe, expect, it, vi } from 'vitest';
import { api, recordTitle, recordsFrom, displayValue, ApiError, resolveLoginEmail, formatLoginError } from './api';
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

  it('resolves all bare usernames and register numbers to @kare.ac.in', () => {
    expect(resolveLoginEmail('99240040112')).toEqual({ email: '99240040112@kare.ac.in' });
    expect(resolveLoginEmail('  99240040113  ')).toEqual({ email: '99240040113@kare.ac.in' });
    expect(resolveLoginEmail('faculty3')).toEqual({ email: 'faculty3@kare.ac.in' });
    expect(resolveLoginEmail('FACULTY28')).toEqual({ email: 'faculty28@kare.ac.in' });
    expect(resolveLoginEmail('admin')).toEqual({ email: 'admin@kare.ac.in' });
    expect(resolveLoginEmail('hod')).toEqual({ email: 'hod@kare.ac.in' });
    expect(resolveLoginEmail('student1')).toEqual({ email: 'student1@kare.ac.in' });
    expect(resolveLoginEmail('someone')).toEqual({ email: 'someone@kare.ac.in' });
    expect(resolveLoginEmail(' User@KARE.AC.IN ')).toEqual({ email: 'user@kare.ac.in' });
  });

  it('rejects empty, whitespace, or malformed @ inputs', () => {
    expect('error' in resolveLoginEmail('')).toBe(true);
    expect('error' in resolveLoginEmail('   ')).toBe(true);
    expect('error' in resolveLoginEmail('user name')).toBe(true);
    expect('error' in resolveLoginEmail('bad@')).toBe(true);
  });

  it('formats login errors for network failures without leaking email existence', () => {
    expect(formatLoginError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 })).toEqual({
      message: 'Network error: unable to reach the authentication server. Check your connection and try again.',
      status: 503,
    });
    expect(formatLoginError({ code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 })).toEqual({
      message: 'Invalid login credentials',
      status: 401,
    });
    expect(formatLoginError({ code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 })).toEqual({
      message: 'Your email address is not confirmed yet. Please confirm your email or contact an administrator.',
      status: 401,
    });
  });
});
