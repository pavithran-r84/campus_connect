import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, recordTitle, recordsFrom, displayValue, ApiError, resolveLoginEmail, formatLoginError } from './api';
import { supabase } from './supabase';

describe('Campus Connect API & Supabase Data Layer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it('allows student/faculty password change only after verifying current password and rejects hod/admin', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });

    const singleProfile = vi.fn().mockResolvedValue({
      data: { id: 'stu-1', email: 'student1@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
      error: null,
    });
    const updateProfileEq = vi.fn().mockResolvedValue({ error: null });
    const updateProfile = vi.fn().mockReturnValue({ eq: updateProfileEq });

    vi.spyOn(supabase, 'from').mockImplementation(() => ({
      select: () => ({ eq: () => ({ maybeSingle: singleProfile }) }),
      update: updateProfile,
    }) as never);

    vi.spyOn(supabase.auth, 'signInWithPassword')
      .mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 } as never,
      })
      .mockResolvedValueOnce({
        data: { user: { id: 'stu-1' } as never, session: {} as never },
        error: null,
      });

    const updateUserSpy = vi.spyOn(supabase.auth, 'updateUser').mockResolvedValue({
      data: { user: { id: 'stu-1' } as never },
      error: null,
    });

    await expect(
      api.post('/auth/change-password', { currentPassword: 'wrong-password', newPassword: 'NewPassword123' }),
    ).rejects.toThrow('Current password is incorrect.');
    expect(updateUserSpy).not.toHaveBeenCalled();

    const okRes = await api.post<{ ok: boolean; changed_at: string }>('/auth/change-password', {
      currentPassword: 'old-password',
      newPassword: 'NewPassword123',
    });
    expect(okRes.ok).toBe(true);
    expect(updateUserSpy).toHaveBeenCalledWith({ password: 'NewPassword123' });
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ last_password_changed_at: okRes.changed_at }));

    singleProfile.mockResolvedValueOnce({
      data: { id: 'hod-1', email: 'hod@kare.ac.in', role: 'hod', display_name: 'HOD', is_active: true },
      error: null,
    });
    await expect(
      api.post('/auth/change-password', { currentPassword: 'x', newPassword: 'NewPassword123' }),
    ).rejects.toThrow(/student and faculty accounts only/i);
  });

  it('ignores already-existing students in /bulk-import/students without rejecting valid new rows', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });

    const insertStudent = vi.fn().mockResolvedValue({ error: null });
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'admin-1', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => Promise.resolve({
            data: [{ student_id: '99240040112', register_number: '99240040112' }],
            error: null,
          }),
          insert: insertStudent,
        } as never;
      }
      return {} as never;
    });

    const invokeSpy = vi.fn().mockResolvedValue({
      data: {
        results: [
          { email: '99240040999@kare.ac.in', password: '99240040999', user_id: 'stu-new-uuid', status: 'created' },
        ],
      },
      error: null,
      response: new Response(null, { status: 200 }),
    });
    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({ invoke: invokeSpy } as never);

    const res = await api.post<{
      count: number;
      skippedCount: number;
      credentials: Array<{ email: string; password: string; role: string }>;
      rowErrors: Array<{ email: string; error: string }>;
    }>('/bulk-import/students', [
      { register_number: '99240040112', name: 'Existing Student', class_code: '24S01', year: 3 },
      { register_number: '99240040999', name: 'New Student', class_code: '24S01', year: 3 },
    ]);

    expect(invokeSpy).toHaveBeenCalledWith('admin-create-users', {
      body: {
        users: [
          expect.objectContaining({
            email: '99240040999@kare.ac.in',
            password: '99240040999',
            role: 'student',
            ignore_existing: true,
          }),
        ],
      },
    });
    expect(res.count).toBe(1);
    expect(res.skippedCount).toBe(1);
    expect(res.credentials).toEqual([{ email: '99240040999@kare.ac.in', password: '99240040999', role: 'student' }]);
    expect(res.rowErrors).toEqual([{ email: '99240040112@kare.ac.in', error: 'Account already exists — ignored.' }]);
    expect(insertStudent).toHaveBeenCalledTimes(1);
  });

  it('rejects /students when register_number is shorter than 6 characters', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase, 'from').mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: 'admin-1', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin', is_active: true },
            error: null,
          }),
        }),
      }),
    }) as never);

    await expect(
      api.post('/students', { register_number: '12345', name: 'Short Reg', class_code: '24S01' }),
    ).rejects.toThrow(/at least 6 characters/i);
  });

  it('omits free_periods in /student/my-faculty and /in-charges and shows HOD cabin status in /student/faculty-availability', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: (cols: string) => {
            if (cols === '*') {
              return {
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'sp-1', user_id: 'stu-1', class_code: '24S01', section: '24S01', year: 3 },
                    error: null,
                  }),
                }),
              };
            }
            return Promise.resolve({ data: [{ class_code: '24S01', section: '24S01' }], error: null });
          },
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ faculty_id: 'f-1', day_of_week: 1, period_number: 1 }],
              error: null,
            }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(
              fn({
                data: [
                  { id: 'tt-1', faculty_id: 'f-1', class_code: '24S01', course_label: 'DBMS', faculty_name: 'Dr. Rao', faculty_alias: 'faculty3', is_hod: false },
                ],
                error: null,
              }),
            ),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  { id: 'f-hod', faculty_id: 'FAC_2', faculty_alias: 'faculty2', full_name: 'Head of Department', designation: 'Head of Department', cabin: 'Block A', email: 'hod@kare.ac.in', phone: '999', office_hours: '10-12', is_active: true },
                  { id: 'f-1', faculty_id: 'FAC_3', faculty_alias: 'faculty3', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', email: 'faculty3@kare.ac.in', phone: '888', office_hours: '2-4', is_active: true },
                ],
                error: null,
              }),
            }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(
              fn({
                data: [
                  { id: 'f-1', faculty_id: 'FAC_3', faculty_alias: 'faculty3', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', email: 'faculty3@kare.ac.in', phone: '888', office_hours: '2-4', is_active: true },
                ],
                error: null,
              }),
            ),
          }),
        } as never;
      }
      if (table === 'responsibilities') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: 'r-1',
                    name: '2024 Batch Coordinator',
                    role_name: '2024 Batch Coordinator',
                    description: 'Batch coord',
                    year_scope: 2024,
                    is_year_coordinator: true,
                    is_custom_role: false,
                    is_active: true,
                    assignments: [
                      {
                        faculty: { id: 'f-1', faculty_id: 'FAC_3', faculty_alias: 'faculty3', designation: 'Professor', full_name: 'Dr. Rao', email: 'faculty3@kare.ac.in', phone: '888', cabin: 'C-201', office_hours: '2-4', is_active: true },
                      },
                    ],
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) => {
              if (ids.includes('f-hod')) {
                return {
                  in: () => ({
                    gt: () => ({
                      order: async () => ({
                        data: [{ faculty_id: 'f-hod', status: 'In cabin', note: 'Available for students', created_at: '2026-12-26T10:00:00Z' }],
                        error: null,
                      }),
                    }),
                  }),
                };
              }
              return {
                order: async () => ({
                  data: [{ faculty_id: 'f-1', day_of_week: 1, period_number: 2, status: 'Open', note: 'In lab', starts_at: '2026-12-20T00:00:00Z', expires_at: '2099-01-01T00:00:00Z' }],
                  error: null,
                }),
              };
            },
          }),
        } as never;
      }
      return {} as never;
    });

    const myFac = await api.get<{ faculty: Array<Record<string, unknown>> }>('/student/my-faculty');
    expect(myFac.faculty).toHaveLength(1);
    expect(myFac.faculty[0].free_periods).toBeUndefined();

    const inCharges = await api.get<{ batch_coordinators: Array<Record<string, unknown>> }>('/in-charges');
    expect(inCharges.batch_coordinators).toHaveLength(1);
    expect(inCharges.batch_coordinators[0].free_periods).toBeUndefined();

    const avail = await api.get<{ faculty: Array<Record<string, unknown>> }>('/student/faculty-availability');
    const hodItem = avail.faculty.find((f) => f.is_hod);
    const regItem = avail.faculty.find((f) => !f.is_hod);
    expect(hodItem?.hod_cabin_status).toBe('In cabin');
    expect(hodItem?.free_periods).toEqual([]);
    const regSlots = (regItem?.free_periods as Array<Record<string, unknown>>) || [];
    const monP2 = regSlots.find((s) => s.day_of_week === 1 && s.period === 2);
    const tueP1 = regSlots.find((s) => s.day_of_week === 2 && s.period === 1);
    expect(monP2?.status).toBe('Open');
    expect(tueP1?.status).toBe('Not reported');
  });

  it('uses faculty_id as initial password when creating faculty in /faculty', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'admin-1', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin', is_active: true },
                error: null,
              }),
            }),
            ilike: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({ or: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({ single: async () => ({ data: { id: 'fp-101', ...row }, error: null }) }),
          }),
        } as never;
      }
      return {} as never;
    });

    const invokeSpy = vi.fn().mockResolvedValue({
      data: {
        results: [{ email: 'faculty101@kare.ac.in', password: 'FAC_101', user_id: 'u-101', status: 'created' }],
      },
      error: null,
      response: new Response(null, { status: 200 }),
    });
    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({ invoke: invokeSpy } as never);

    const res = await api.post<{ credentials: Array<{ email: string; password: string; role: string }> }>('/faculty', {
      faculty_id: 'FAC_101',
      alias_or_email: 'faculty101',
      display_name: 'Dr. Test',
      role: 'faculty',
    });
    expect(invokeSpy).toHaveBeenCalledWith('admin-create-users', {
      body: {
        users: [expect.objectContaining({ email: 'faculty101@kare.ac.in', password: 'FAC_101', role: 'faculty' })],
      },
    });
    expect(res.credentials).toEqual([{ email: 'faculty101@kare.ac.in', password: 'FAC_101', role: 'faculty' }]);

    await expect(
      api.post('/faculty', { faculty_id: 'F101', alias_or_email: 'faculty102', display_name: 'Short ID', role: 'faculty' }),
    ).rejects.toThrow(/at least 6 characters/i);
  });

  it('extracts timetable entries via backend parser on /timetables/upload and replaces entries cleanly on /publish', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });

    const insertedTimetableRows: Array<Record<string, unknown>> = [];
    const deletedUploadIds: string[] = [];
    const uploadStatusUpdates: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          page_count: 2,
          entry_count: 2,
          entries: [
            {
              faculty_alias: 'faculty1',
              page_number: 1,
              day_of_week: 1,
              period_number: 1,
              start_time: '09:00',
              end_time: '10:00',
              class_code: '24S01',
              course_label: 'DBMS',
              room: '8301',
            },
            {
              faculty_alias: 'faculty99',
              page_number: 99,
              day_of_week: 2,
              period_number: 2,
              start_time: '10:00',
              end_time: '11:00',
              class_code: '24S02',
              course_label: 'OS',
              room: '8302',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      upload: async () => ({ data: { path: 'timetable_test.pdf' }, error: null }),
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'admin-1', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: async () => ({
            data: [{ id: 'fp-uuid-1', faculty_id: 'FAC_1', faculty_alias: 'faculty1', email: 'faculty1@kare.ac.in' }],
            error: null,
          }),
        } as never;
      }
      if (table === 'timetable_uploads') {
        return {
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => ({ data: { id: 'upload-1', ...row }, error: null }),
            }),
          }),
          update: (vals: Record<string, unknown>) => {
            uploadStatusUpdates.push(vals);
            return {
              eq: () => ({
                neq: async () => ({ error: null }),
                then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ error: null })),
              }),
            };
          },
        } as never;
      }
      if (table === 'timetable_entries') {
        return {
          insert: async (rows: Array<Record<string, unknown>>) => {
            insertedTimetableRows.push(...rows);
            return { error: null };
          },
          delete: () => ({
            eq: async (col: string, val: string) => {
              if (col === 'upload_id') deletedUploadIds.push(val);
              return { error: null };
            },
          }),
        } as never;
      }
      return {} as never;
    });

    const form = new FormData();
    form.append('file', new File(['%PDF-1.4'], 'tt.pdf', { type: 'application/pdf' }));

    const uploaded = await api.post<{ id: string; entry_count: number; processing_message: string }>('/timetables/upload', form);
    expect(uploaded.entry_count).toBe(1);
    expect(uploaded.processing_message).toMatch(/Extracted 1 entries across 2 pages/i);
    expect(uploaded.processing_message).toMatch(/1 entries skipped/i);
    expect(insertedTimetableRows).toHaveLength(1);
    expect(insertedTimetableRows[0]).toMatchObject({
      upload_id: 'upload-1',
      faculty_id: 'fp-uuid-1',
      faculty_alias: 'faculty1',
      class_code: '24S01',
      room: '8301',
      start_time: '09:00',
      end_time: '09:50',
    });

    await api.post('/timetables/upload-1/publish', {
      entries: [
        {
          faculty_id: 'fp-uuid-1',
          faculty_alias: 'faculty1',
          day_of_week: 1,
          period_number: 1,
          course_label: 'DBMS',
          class_name: '24S01',
          room_number: '8301',
        },
      ],
    });
    expect(deletedUploadIds).toEqual(['upload-1']);
    expect(uploadStatusUpdates.some((u) => u.status === 'rejected')).toBe(true);
    expect(uploadStatusUpdates.some((u) => u.status === 'published' && u.entry_count === 1)).toBe(true);
  });
});
