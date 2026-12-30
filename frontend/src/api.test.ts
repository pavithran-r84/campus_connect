import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, recordTitle, recordsFrom, displayValue, ApiError, resolveLoginEmail, formatLoginError } from './api';
import { supabase } from './supabase';

describe('Campus Connect API & Supabase Data Layer', () => {
  beforeEach(() => {
    vi.spyOn(supabase, 'channel').mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    } as never);
    vi.spyOn(supabase, 'removeChannel').mockResolvedValue('ok' as never);
    vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: null,
      error: { message: 'Mocked default RPC' },
    } as never);
  });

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
            in: async (_col: string, ids: string[]) => ({
              data: ids.map((id) => ({ id, email: `${id}@kare.ac.in` })),
              error: null,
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
            in: async (_col: string, ids: string[]) => ({
              data: ids.map((id) => ({ id, email: `${id}@kare.ac.in` })),
              error: null,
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

  it('loads taught and free periods in /faculty/my-schedule and throws on timetable RLS/query failure', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-user-1' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-user-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Faculty 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fp-1', user_id: 'fac-user-1', faculty_id: 'FAC_1', full_name: 'Faculty 1' },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'timetable_uploads') {
        return {
          select: () => ({
            eq: async () => ({ data: [{ id: 'up-pub-1' }], error: null }),
          }),
        } as never;
      }
      if (table === 'timetable_entries') {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [
                  { day_of_week: 1, period_number: 1, class_code: '24S01', course_label: 'DBMS', room: '8301' },
                  { day_of_week: 2, period_number: null, start_time: '10:00:00', class_code: '24S12', course_label: 'OS', room: '8302' },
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
            eq: () => ({
              order: async () => ({
                data: [{ id: 'av-1', day_of_week: 1, period_number: 2, status: 'Open', note: 'In cabin' }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const sched = await api.get<{
      grid: Array<{ day_of_week: number; periods: Array<Record<string, unknown>> }>;
      free_slots: Array<Record<string, unknown>>;
    }>('/faculty/my-schedule');

    const day1 = sched.grid.find((d) => d.day_of_week === 1)!;
    const day2 = sched.grid.find((d) => d.day_of_week === 2)!;
    expect(day1.periods[0]).toMatchObject({ is_taught: true, subject: 'DBMS', class_name: '24S01' });
    expect(day1.periods[1]).toMatchObject({ is_taught: false, status: 'Open', note: 'In cabin' });
    expect(day2.periods[1]).toMatchObject({ is_taught: true, subject: 'OS', class_name: '24S12' });
    expect(sched.free_slots).toHaveLength(38);

    // Verify RLS / DB query failure on timetable_uploads is surfaced instead of returning 40 free periods
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-user-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Faculty 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fp-1', user_id: 'fac-user-1', faculty_id: 'FAC_1', full_name: 'Faculty 1' },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'timetable_uploads') {
        return {
          select: () => ({
            eq: async () => ({ data: null, error: { message: 'permission denied' } }),
          }),
        } as never;
      }
      return {} as never;
    });

    await expect(api.get('/faculty/my-schedule')).rejects.toThrow(/Unable to load published timetable/i);
  });

  it('downloads storage documents with .pdf extension, proper MIME type, and deferred URL revocation', async () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-doc-url');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const rawBlob = new Blob(['%PDF-1.4 fake content'], { type: 'application/octet-stream' });
    const downloadSpy = vi.fn().mockResolvedValue({ data: rawBlob, error: null });
    const signedUrlSpy = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://example.supabase.co/signed/leave_form.pdf' }, error: null });
    const winOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      download: downloadSpy,
      createSignedUrl: signedUrlSpy,
    } as never);

    let capturedAnchorDownload = '';
    const origAppend = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node: Node) => {
      if (node instanceof HTMLAnchorElement) capturedAnchorDownload = node.download;
      return origAppend(node);
    });

    await api.downloadDocument('/documents/170000_leave_form.pdf', 'Leave Form');
    expect(downloadSpy).toHaveBeenCalledWith('170000_leave_form.pdf');
    expect(capturedAnchorDownload).toBe('Leave Form.pdf');
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    const createdArg = createUrlSpy.mock.calls[0][0] as Blob;
    expect(createdArg.type).toBe('application/pdf');
    // Must not revoke synchronously on click
    expect(revokeSpy).not.toHaveBeenCalled();

    await api.openDocument('documents/170000_leave_form.pdf', 'Leave Form');
    expect(signedUrlSpy).toHaveBeenCalledWith('170000_leave_form.pdf', 300);
    expect(winOpenSpy).toHaveBeenCalledWith('https://example.supabase.co/signed/leave_form.pdf', '_blank', 'noopener,noreferrer');

    // Reject non-PDF corrupt bytes cleanly when downloading a PDF
    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      download: async () => ({ data: new Blob(['not a pdf body'], { type: 'application/pdf' }), error: null }),
    } as never);
    await expect(api.downloadDocument('corrupt.pdf', 'Corrupt.pdf')).rejects.toThrow(/not a valid PDF document/i);

    // Reject empty or JSON error blobs cleanly
    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      download: async () => ({ data: new Blob(['{"error":"Object not found"}'], { type: 'application/json' }), error: null }),
    } as never);
    await expect(api.downloadDocument('missing.pdf', 'Missing')).rejects.toThrow(/Object not found/i);
  });

  it('supports editing and deleting procedures and documents (with storage cleanup)', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'hod-1' } } as never },
      error: null,
    });

    const removedPaths: string[][] = [];
    const uploadedPaths: string[] = [];
    const deletedTables: string[] = [];

    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      upload: async (path: string) => {
        uploadedPaths.push(path);
        return { error: null };
      },
      remove: async (paths: string[]) => {
        removedPaths.push(paths);
        return { error: null };
      },
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'hod-1', email: 'hod@kare.ac.in', role: 'hod', display_name: 'HOD', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'procedures') {
        return {
          update: (vals: Record<string, unknown>) => ({
            eq: () => ({
              select: () => ({
                single: async () => ({ data: { id: 'proc-1', ...vals }, error: null }),
              }),
            }),
          }),
          delete: () => ({
            eq: async () => {
              deletedTables.push('procedures');
              return { error: null };
            },
          }),
        } as never;
      }
      if (table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'doc-1', storage_path: 'old_calendar.pdf' },
                error: null,
              }),
            }),
          }),
          update: (vals: Record<string, unknown>) => ({
            eq: () => ({
              select: () => ({
                single: async () => ({ data: { id: 'doc-1', ...vals }, error: null }),
              }),
            }),
          }),
          delete: () => ({
            eq: async () => {
              deletedTables.push('documents');
              return { error: null };
            },
          }),
        } as never;
      }
      return {} as never;
    });

    const updatedProc = await api.patch<{ title: string }>('/procedures/proc-1', {
      title: 'Updated Bonafide',
      category: 'Certificate',
      description: 'Updated desc',
      steps: ['Step 1'],
      required_documents: ['ID Card'],
    });
    expect(updatedProc.title).toBe('Updated Bonafide');

    await api.delete('/procedures/proc-1');
    expect(deletedTables).toContain('procedures');

    const docForm = new FormData();
    docForm.append('title', 'Updated Calendar');
    docForm.append('category', 'Calendar');
    docForm.append('description', '2026-27');
    docForm.append('file', new File(['%PDF-1.4 new'], 'new_calendar.pdf', { type: 'application/pdf' }));
    const updatedDoc = await api.patch<{ title: string; original_filename: string }>('/documents/doc-1', docForm);
    expect(updatedDoc.title).toBe('Updated Calendar');
    expect(updatedDoc.original_filename).toBe('new_calendar.pdf');
    expect(uploadedPaths).toHaveLength(1);
    expect(removedPaths).toContainEqual(['old_calendar.pdf']);

    await api.delete('/documents/doc-1');
    expect(deletedTables).toContain('documents');
    expect(removedPaths).toHaveLength(2);
  });

  it('enforces max 2 sections per faculty coordinator and restricts faculty student edits to contact fields', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'hod-1' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'hod-1', email: 'hod@kare.ac.in', role: 'hod', display_name: 'HOD', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { id: 'cc-1', class_code: '24S01' },
                { id: 'cc-2', class_code: '24S02' },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    await expect(
      api.post('/class-coordinators/assign', { class_code: '24S03', faculty_id: 'fac-1' }),
    ).rejects.toThrow(/at most 2 sections/i);

    // Faculty coordinator editing student personal details vs forbidden identity fields
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-user-1' } } as never },
      error: null,
    });

    const updatedStudentPayloads: Array<Record<string, unknown>> = [];
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-user-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Faculty 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-1', user_id: 'fac-user-1', email: 'faculty1@kare.ac.in', full_name: 'Faculty 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            eq: () => ({
              ilike: () => ({
                maybeSingle: async () => ({ data: { id: 'cc-1' }, error: null }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'stu-1',
                  user_id: 'stu-user-1',
                  student_id: '99240040112',
                  register_number: '99240040112',
                  class_code: '24S01',
                  section: '24S01',
                  year: 3,
                },
                error: null,
              }),
            }),
          }),
          update: (vals: Record<string, unknown>) => {
            updatedStudentPayloads.push(vals);
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: { id: 'stu-1', ...vals }, error: null }),
                }),
              }),
            };
          },
        } as never;
      }
      return {} as never;
    });

    await expect(
      api.patch('/students/stu-1', { register_number: '99240049999', phone: '9876543210' }),
    ).rejects.toThrow(/Only administrators can modify register number/i);

    const saved = await api.patch<{ phone: string }>('/students/stu-1', {
      phone: '9876543210',
      parent_name: 'Mr. Kumar',
      parent_phone: '9876501234',
      address: '12 Main St, Madurai',
    });
    expect(saved.phone).toBe('9876543210');
    expect(updatedStudentPayloads[0]).toEqual({
      phone: '9876543210',
      parent_name: 'Mr. Kumar',
      parent_phone: '9876501234',
      address: '12 Main St, Madurai',
    });
  });

  it('includes HOD availability, new documents, and new procedures in /student/notifications and builds /student/my-timetable with HOD privacy', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-user-1' } } as never },
      error: null,
    });

    let dismissedNotifications = ['fac-dismissed'];
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-user-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'sp-1',
                  class_code: '24S01',
                  section: '24S01',
                  year: 3,
                  last_seen_notifications_at: '2026-12-28T09:00:00Z',
                  dismissed_notifications: dismissedNotifications,
                },
                error: null,
              }),
            }),
          }),
          update: (vals: { dismissed_notifications?: string[] }) => {
            if (Array.isArray(vals.dismissed_notifications)) {
              dismissedNotifications = vals.dismissed_notifications;
            }
            return {
              eq: async () => ({ error: null }),
            };
          },
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            order: () => ({
              order: async () => ({
                data: [
                  {
                    id: 'tt-1',
                    faculty_id: 'fac-1',
                    class_code: '24S01',
                    course_label: 'CS301 Networks',
                    room: '8304',
                    day_of_week: 1,
                    period_number: 2,
                    faculty_name: 'Dr. Priya Nair',
                    is_hod: false,
                  },
                  {
                    id: 'tt-2',
                    faculty_id: 'hod-fac-1',
                    class_code: '24S01',
                    course_label: 'CS399 Seminar',
                    room: null,
                    day_of_week: 2,
                    period_number: 4,
                    faculty_name: 'HOD',
                    is_hod: true,
                  },
                ],
                error: null,
              }),
            }),
            then: (fn: (v: unknown) => unknown) =>
              Promise.resolve(fn({ data: [{ faculty_id: 'fac-1', class_code: '24S01' }], error: null })),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { id: 'fac-1', faculty_alias: 'faculty1', designation: 'Assistant Professor', full_name: 'Dr. Priya Nair' },
                { id: 'hod-fac-1', faculty_alias: 'faculty2', designation: 'Head of Department', full_name: 'Dr. Suresh Babu' },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({
                  data: [{ id: 'doc-1', title: 'Bonafide Application Form', category: 'Forms', created_at: '2026-12-28T11:00:00Z' }],
                  error: null,
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'procedures') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({
                  data: [{ id: 'proc-1', title: 'Industrial Visit Approval', category: 'Academic', created_at: '2026-12-28T10:30:00Z' }],
                  error: null,
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: (cols: string) => {
            if (cols.includes('faculty:faculty_profiles')) {
              return {
                order: () => ({
                  limit: () => ({
                    in: async () => ({
                      data: [
                        {
                          id: 'av-fac-1',
                          faculty_id: 'fac-1',
                          status: 'Open',
                          day_of_week: 1,
                          period_number: 3,
                          note: 'In cabin',
                          created_at: '2026-12-28T08:30:00Z',
                          faculty: { full_name: 'Dr. Priya Nair', faculty_alias: 'faculty1', designation: 'Assistant Professor' },
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              in: () => ({
                in: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [
                        {
                          id: 'av-hod-1',
                          faculty_id: 'hod-fac-1',
                          status: 'In cabin',
                          note: 'Available until 4 PM',
                          created_at: '2026-12-28T12:00:00Z',
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        } as never;
      }
      return {} as never;
    });

    const notifRes = await api.get<{ notifications: Array<{ id: string; type: string; faculty_name: string; is_unread: boolean }>; unread_count: number }>('/student/notifications');
    expect(notifRes.unread_count).toBe(3);
    expect(notifRes.notifications.map((n) => n.type)).toEqual([
      'hod_availability',
      'document',
      'procedure',
      'faculty_availability',
    ]);
    expect(notifRes.notifications[0].faculty_name).toBe('Dr. Suresh Babu');

    await api.post('/student/notifications/dismiss', { id: 'hod-av-hod-1' });
    const afterDismiss = await api.get<{ notifications: Array<{ id: string }>; unread_count: number }>('/student/notifications');
    expect(afterDismiss.notifications.some((n) => n.id === 'hod-av-hod-1')).toBe(false);
    expect(afterDismiss.unread_count).toBe(2);

    const ttRes = await api.get<{
      class_code: string;
      entry_count: number;
      grid: Array<{ day_of_week: number; periods: Array<{ period: number; slots: Array<{ course_label: string; faculty_name: string; room: string | null; is_hod: boolean }> }> }>;
    }>('/student/my-timetable');
    expect(ttRes.class_code).toBe('24S01');
    expect(ttRes.entry_count).toBe(2);
    expect(ttRes.grid).toHaveLength(5);
    const monPeriod2 = ttRes.grid[0].periods[1].slots[0];
    expect(monPeriod2).toMatchObject({ course_label: 'CS301 Networks', faculty_name: 'Dr. Priya Nair', room: '8304', is_hod: false });
    const tuePeriod4 = ttRes.grid[1].periods[3].slots[0];
    expect(tuePeriod4).toMatchObject({ course_label: 'CS399 Seminar', faculty_name: 'Dr. Suresh Babu', room: null, is_hod: true });
  });

  it('returns the logged-in student class count via get_my_class_student_count on /overview/counts', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-user-1' } } as never },
      error: null,
    });

    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: 58, error: null } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-user-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ class_code: '24S01', section: '24S01', year: 3 }],
              error: null,
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: async () => ({ count: 12, error: null }),
        }),
      } as never;
    });

    const overview = await api.get<{ active_students: number; student_class_code: string | null }>('/overview/counts');
    expect(rpcSpy).toHaveBeenCalledWith('get_my_class_student_count');
    expect(overview.active_students).toBe(58);
    expect(overview.student_class_code).toBe('24S01');
  });

  it('supports subject-based faculty lookup, type filtering, and relevance ranking in /search', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-search-1' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-search-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              or: (expr: string) => ({
                limit: async () => {
                  const match = /%([^%]+)%/.exec(expr);
                  const needle = (match?.[1] || '').toLowerCase();
                  const rows = [
                    { id: 'fac-2', faculty_id: 'FAC_2', full_name: 'Dr. Kavitha Rao', designation: 'Professor', cabin: 'B-102', faculty_alias: 'faculty20' },
                    { id: 'fac-1', faculty_id: 'FAC_1', full_name: 'Rao', designation: 'Assistant Professor', cabin: 'A-101', faculty_alias: 'faculty1' },
                  ];
                  return {
                    data: rows.filter((r) => `${r.full_name} ${r.designation} ${r.cabin}`.toLowerCase().includes(needle)),
                    error: null,
                  };
                },
              }),
            }),
            in: async () => ({
              data: [
                { id: 'fac-tt-1', faculty_id: 'FAC_9', full_name: 'Dr. Meena', designation: 'Associate Professor', cabin: 'C-305', faculty_alias: 'faculty9', is_active: true },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            ilike: (_col: string, pattern: string) => ({
              limit: async () => {
                const needle = pattern.replace(/%/g, '').toLowerCase();
                const allRows = [
                  { faculty_id: 'fac-tt-1', course_label: 'CS301 Operating Systems', class_code: '24S01', faculty_name: 'Dr. Meena', faculty_alias: 'faculty9', is_hod: false },
                ];
                return {
                  data: allRows.filter((r) => r.course_label.toLowerCase().includes(needle)),
                  error: null,
                };
              },
            }),
          }),
        } as never;
      }
      if (table === 'responsibilities') {
        return { select: () => ({ eq: () => ({ or: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) } as never;
      }
      if (table === 'procedures') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({
                limit: async () => ({
                  data: [{ id: 'proc-1', title: 'Lab Rao Guidelines', category: 'Academic', description: 'Lab protocol', steps: [], required_documents: [], responsible_faculty: null }],
                  error: null,
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'documents') {
        return { select: () => ({ eq: () => ({ or: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) } as never;
      }
      return { select: () => ({ eq: async () => ({ data: [], error: null }) }) } as never;
    });

    const allRes = await api.get<{ results: Array<{ id: string; type: string; title: string; detail: string }> }>('/search?q=Rao');
    expect(allRes.results.map((r) => r.title)).toEqual(['Rao', 'Dr. Kavitha Rao', 'Lab Rao Guidelines']);

    const courseRes = await api.get<{ results: Array<{ id: string; type: string; title: string; detail: string }> }>('/search?q=CS301&type=faculty');
    expect(courseRes.results).toHaveLength(1);
    expect(courseRes.results[0]).toMatchObject({ id: 'fac-tt-1', type: 'faculty', title: 'Dr. Meena' });
    expect(courseRes.results[0].detail).toContain('Teaches CS301 Operating Systems');
  });

  it('omits free_periods in /faculty/:id/public-profile when the caller is a faculty user', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-viewer-1' } } as never },
      error: null,
    });

    const fromSpy = vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-viewer-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Dr. Viewer', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'fac-target-1',
                  faculty_id: 'FAC_7',
                  full_name: 'Dr. Peer Faculty',
                  designation: 'Associate Professor',
                  cabin: 'B-301',
                  office_hours: '3 PM - 4 PM',
                  email: 'faculty7@kare.ac.in',
                  phone: '9876500007',
                  faculty_alias: 'faculty7',
                  assignments: [],
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return { select: () => ({ in: async () => ({ data: [], error: null }) }) } as never;
    });

    const profile = await api.get<{ name: string; cabin: string; free_periods: unknown[] }>('/faculty/fac-target-1/public-profile');
    expect(profile.name).toBe('Dr. Peer Faculty');
    expect(profile.cabin).toBe('B-301');
    expect(profile.free_periods).toEqual([]);
    expect(fromSpy).not.toHaveBeenCalledWith('student_timetable_view');
    expect(fromSpy).not.toHaveBeenCalledWith('availability_updates');
  });

  it('greets by name on hi, returns procedure + form details, and enforces role-specific RAG context in /chat', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-rag-1' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-rag-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Aarav Sharma', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [{ id: 'sp-1', class_code: '24S01', section: '24S01', year: 3, register_number: '99240040112' }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            limit: async () => ({
              data: [
                {
                  id: 'cc-1',
                  class_code: '24S01',
                  faculty: {
                    id: 'fac-cc-1',
                    full_name: 'Dr. Kavitha',
                    designation: 'Associate Professor',
                    cabin: 'A-105',
                    phone: '9876543210',
                    email: 'kavitha@kare.ac.in',
                    faculty_alias: 'faculty5',
                    is_active: true,
                  },
                },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'procedures') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'proc-bon-1',
                    title: 'Bonafide Certificate',
                    category: 'Certificates',
                    description: 'Issue official bonafide letter for students.',
                    steps: ['Fill bonafide form', 'Get coordinator signature', 'Submit at CSE office'],
                    required_documents: ['College ID Card', 'Fee Receipt'],
                    responsible_faculty: { id: 'fac-cc-1', full_name: 'Dr. Kavitha', designation: 'Associate Professor', cabin: 'A-105', email: 'kavitha@kare.ac.in' },
                  },
                  {
                    id: 'proc-ncgpa-1',
                    title: 'Non cgpa',
                    category: 'Certificate',
                    description: 'for the year 2024 and 2023 batch they should complete the 7 certificate in each group 2 and group 3 for further details contact the respective groups incharge',
                    steps: ['Complete 7 certificates'],
                    required_documents: ['Verified Certificate in a pdf of all 7'],
                    responsible_faculty: { id: 'fac-23', full_name: 'Faculty 23', designation: 'Faculty', cabin: '85A10', email: 'faculty23@kare.ac.in' },
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'doc-bon-1',
                    title: 'Bonafide Application Form',
                    category: 'Student Forms',
                    description: 'Printable PDF template for bonafide certificate requests.',
                    storage_path: 'forms/bonafide.pdf',
                    original_filename: 'bonafide_form.pdf',
                    mime_type: 'application/pdf',
                  },
                  {
                    id: 'doc-od-1',
                    title: 'On-Duty Permission Form',
                    category: 'Student Forms',
                    description: 'OD permission template.',
                    storage_path: 'forms/od_form.pdf',
                    original_filename: 'od_form.pdf',
                    mime_type: 'application/pdf',
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'responsibilities') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'resp-2024',
                    name: '2024 Batch Coordinator',
                    role_name: '2024 Batch Coordinator',
                    description: 'Coordinates academic operations for 2024 Batch CSE.',
                    year_scope: 2024,
                    assignments: [{ effective_to: null, faculty: { id: 'fac-18', full_name: 'Faculty 18', cabin: '85A2', email: 'faculty18@kare.ac.in', is_active: true } }],
                  },
                  {
                    id: 'resp-ncgpa',
                    name: 'Non-CGPA Overall incharge',
                    role_name: 'Non-CGPA Overall incharge',
                    description: 'Department academic in-charge for Non-CGPA Overall incharge',
                    year_scope: null,
                    assignments: [{ effective_to: null, faculty: { id: 'fac-20', full_name: 'Faculty 20', cabin: '85A6', email: 'faculty20@kare.ac.in', is_active: true } }],
                  },
                  {
                    id: 'resp-ee',
                    name: 'EE Credit incharge',
                    role_name: 'EE Credit incharge',
                    description: 'Department academic in-charge for EE Credit incharge',
                    year_scope: null,
                    assignments: [{ effective_to: null, faculty: { id: 'fac-4', full_name: 'Faculty 4', cabin: null, email: 'faculty4@kare.ac.in', is_active: true } }],
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  { id: 'fac-hod', faculty_id: 'FAC_2', full_name: 'Dr. Suresh', designation: 'Head of Department', cabin: 'HOD-Room', faculty_alias: 'faculty2' },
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
            in: () => ({
              in: () => ({
                gt: () => ({
                  order: async () => ({
                    data: [{ faculty_id: 'fac-hod', status: 'In cabin', note: 'Available till 4 PM' }],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
          limit: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    const greetRes = await api.post<{ answer: string; sources: unknown[] }>('/chat', { question: 'hi' });
    expect(greetRes.answer).toContain('Hi Aarav Sharma! How can I help you today?');
    expect(greetRes.sources).toEqual([]);

    const procFormRes = await api.post<{ answer: string; sources: Array<Record<string, unknown>> }>('/chat', {
      question: 'Bonafide procedure and form details',
    });
    expect(procFormRes.answer).toContain('Official Procedure "Bonafide Certificate"');
    expect(procFormRes.answer).toContain('1. Fill bonafide form');
    expect(procFormRes.answer).toContain('College ID Card, Fee Receipt');
    expect(procFormRes.answer).toContain('Form / Document "Bonafide Application Form"');
    expect(procFormRes.answer).toContain('bonafide_form.pdf');
    expect(procFormRes.sources.some((s) => s.type === 'procedure' && s.raw_title === 'Bonafide Certificate')).toBe(true);
    expect(procFormRes.sources.some((s) => s.type === 'document' && s.storage_path === 'forms/bonafide.pdf')).toBe(true);

    const coordOnlyRes = await api.post<{ answer: string; sources: Array<Record<string, unknown>> }>('/chat', {
      question: 'Who is my class coordinator?',
    });
    expect(coordOnlyRes.answer).toContain('Your Class (24S01');
    expect(coordOnlyRes.answer).toContain('Dr. Kavitha');
    expect(coordOnlyRes.answer).not.toContain('Non cgpa');
    expect(coordOnlyRes.answer).not.toContain('2024 Batch Coordinator');
    expect(coordOnlyRes.answer).not.toContain('Non-CGPA Overall incharge');
    expect(coordOnlyRes.answer).not.toContain('EE Credit incharge');
    expect(coordOnlyRes.sources).toHaveLength(1);

    const procOnlyRes = await api.post<{ answer: string }>('/chat', { question: 'Bonafide procedure details' });
    expect(procOnlyRes.answer).toContain('Bonafide Certificate');
    expect(procOnlyRes.answer).not.toContain('Non cgpa');
    expect(procOnlyRes.answer).not.toContain('Bonafide Application Form');

    const formOnlyRes = await api.post<{ answer: string }>('/chat', { question: 'Bonafide form details' });
    expect(formOnlyRes.answer).toContain('Bonafide Application Form');
    expect(formOnlyRes.answer).not.toContain('On-Duty Permission Form');
    expect(formOnlyRes.answer).not.toContain('Official Procedure "Bonafide Certificate"');

    const inchargeOnlyRes = await api.post<{ answer: string }>('/chat', { question: 'Who is Non-CGPA Overall incharge?' });
    expect(inchargeOnlyRes.answer).toContain('Non-CGPA Overall incharge');
    expect(inchargeOnlyRes.answer).toContain('Faculty 20');
    expect(inchargeOnlyRes.answer).not.toContain('Official Procedure "Non cgpa"');
    expect(inchargeOnlyRes.answer).not.toContain('EE Credit incharge');
    expect(inchargeOnlyRes.answer).not.toContain('2024 Batch Coordinator');

    const allFormsRes = await api.post<{ answer: string }>('/chat', { question: 'What forms are available?' });
    expect(allFormsRes.answer).toContain('Bonafide Application Form');
    expect(allFormsRes.answer).toContain('On-Duty Permission Form');

    const coordRes = await api.post<{ answer: string }>('/chat', { question: 'Who is my class coordinator and HOD status?' });
    expect(coordRes.answer).toContain('Your Class (24S01');
    expect(coordRes.answer).toContain('Dr. Kavitha');
    expect(coordRes.answer).toContain('Available in cabin (Available till 4 PM)');
    expect(coordRes.answer).not.toContain('HOD-Room');
  });

  it('isolates faculty1 from faculty10/11, omits subjects, ignores prior history on cabin of faculty3, and filters faculty my free period of day2', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-fac-isolation' } } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-fac-isolation', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student One', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  { id: 'f-1', faculty_id: 'FAC_1', full_name: 'Faculty 1', designation: 'Faculty', cabin: '83A1', email: 'faculty1@kare.ac.in', faculty_alias: 'faculty1' },
                  { id: 'f-10', faculty_id: 'FAC_10', full_name: 'Faculty 10', designation: 'Faculty', cabin: '83A2', email: 'faculty10@kare.ac.in', faculty_alias: 'faculty10' },
                  { id: 'f-11', faculty_id: 'FAC_11', full_name: 'Faculty 11', designation: 'Faculty', cabin: '83A6', email: 'faculty11@kare.ac.in', faculty_alias: 'faculty11' },
                  { id: 'f-3', faculty_id: 'FAC_3', full_name: 'Faculty 3', designation: 'Faculty', cabin: null, email: 'faculty3@kare.ac.in', faculty_alias: 'faculty3' },
                  { id: 'f-2', faculty_id: 'FAC_2', full_name: 'Head of Department', designation: 'Head of Department', cabin: 'HOD-Room', faculty_alias: 'faculty2' },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { faculty_id: 'f-1', day_of_week: 1, period_number: 1, course_label: '2-CSE-DS' },
                { faculty_id: 'f-1', day_of_week: 2, period_number: 2, course_label: '3-SHIP-DAA' },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({
                data: [{ faculty_id: 'f-1', day_of_week: 1, period_number: 2, status: 'open', note: '' }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'responsibilities') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'r-23',
                    name: '2023 Batch Coordinator',
                    role_name: '2023 Batch Coordinator',
                    year_scope: 2023,
                    assignments: [{ effective_to: null, faculty: { id: 'f-16', full_name: 'Faculty 16', cabin: '84A10', email: 'faculty16@kare.ac.in', faculty_alias: 'faculty16', is_active: true } }],
                  },
                  {
                    id: 'r-24',
                    name: '2024 Batch Coordinator',
                    role_name: '2024 Batch Coordinator',
                    year_scope: 2024,
                    assignments: [{ effective_to: null, faculty: { id: 'f-18', full_name: 'Faculty 18', cabin: '85A2', email: 'faculty18@kare.ac.in', faculty_alias: 'faculty18', is_active: true } }],
                  },
                  {
                    id: 'r-25',
                    name: '2025 Batch Coordinator',
                    role_name: '2025 Batch Coordinator',
                    year_scope: 2025,
                    assignments: [{ effective_to: null, faculty: { id: 'f-12', full_name: 'Faculty 12', cabin: '83A12', email: 'faculty12@kare.ac.in', faculty_alias: 'faculty12', is_active: true } }],
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
          limit: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    const f1Free = await api.post<{ answer: string }>('/chat', { question: 'free preiod of faculty1' });
    expect(f1Free.answer).toContain('Faculty Faculty 1:');
    expect(f1Free.answer).toContain('Free Periods:');
    expect(f1Free.answer).toContain('Day1: P2 (Open)');
    expect(f1Free.answer).not.toContain('Faculty 10');
    expect(f1Free.answer).not.toContain('Faculty 11');
    expect(f1Free.answer).not.toContain('Teaches:');
    expect(f1Free.answer).not.toContain('2-CSE-DS');

    const f1Day1Res = await api.post<{ answer: string }>('/chat', { question: 'free period of faculty1 on day1' });
    expect(f1Day1Res.answer).toContain('Faculty Faculty 1:');
    expect(f1Day1Res.answer).toContain('Day1: P2');
    expect(f1Day1Res.answer).not.toContain('Day2:');
    expect(f1Day1Res.answer).not.toContain('2023 Batch Coordinator');
    expect(f1Day1Res.answer).not.toContain('2024 Batch Coordinator');
    expect(f1Day1Res.answer).not.toContain('2025 Batch Coordinator');
    expect(f1Day1Res.answer).not.toContain('Faculty 16');

    const f1SpaceDay1Res = await api.post<{ answer: string }>('/chat', { question: 'free period of Faculty 1 on day1' });
    expect(f1SpaceDay1Res.answer).toContain('Faculty Faculty 1:');
    expect(f1SpaceDay1Res.answer).toContain('Day1: P2');
    expect(f1SpaceDay1Res.answer).not.toContain('Faculty 16');

    const f1FuzzyAvail = await api.post<{ answer: string }>('/chat', { question: 'availablility of faculty1' });
    expect(f1FuzzyAvail.answer).toContain('Faculty Faculty 1:');
    expect(f1FuzzyAvail.answer).toContain('Free Periods:');
    expect(f1FuzzyAvail.answer).toContain('Day1: P2 (Open)');
    expect(f1FuzzyAvail.answer).not.toContain('Faculty 10');

    const f3Cabin = await api.post<{ answer: string }>('/chat', { question: 'cabin of faculty3' });
    expect(f3Cabin.answer).toContain('Faculty Faculty 3:');
    expect(f3Cabin.answer).toContain('Cabin: Not recorded');
    expect(f3Cabin.answer).not.toContain('Faculty 1');
    expect(f3Cabin.answer).not.toContain('Head of Department');
    expect(f3Cabin.answer).not.toContain('Teaches:');

    // Verify typo-tolerant browse ("avaiable form"), personal "my batch coordinator", and fuzzy entity ("bonafied procedur", "noncgpa incharage")
    vi.restoreAllMocks();
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-rag-all' } } as never },
      error: null,
    });
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-rag-all', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [{ id: 'sp-1', class_code: '24S01', section: '24S01', year: 3, register_number: '99240040112' }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            limit: async () => ({
              data: [{ id: 'cc-1', class_code: '24S01', faculty: { id: 'f-1', full_name: 'Faculty 1', cabin: '83A1', email: 'faculty1@kare.ac.in', is_active: true } }],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'responsibilities') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'resp-2023',
                    name: '2023 Batch Coordinator',
                    role_name: '2023 Batch Coordinator',
                    description: '2023 batch coordinator',
                    year_scope: 2023,
                    assignments: [{ effective_to: null, faculty: { id: 'f-16', full_name: 'Faculty 16', cabin: '84A10', email: 'faculty16@kare.ac.in', is_active: true } }],
                  },
                  {
                    id: 'resp-2024',
                    name: '2024 Batch Coordinator',
                    role_name: '2024 Batch Coordinator',
                    description: '2024 batch coordinator',
                    year_scope: 2024,
                    assignments: [{ effective_to: null, faculty: { id: 'f-18', full_name: 'Faculty 18', cabin: '85A2', email: 'faculty18@kare.ac.in', is_active: true } }],
                  },
                  {
                    id: 'resp-ncgpa',
                    name: 'Non-CGPA Overall incharge',
                    role_name: 'Non-CGPA Overall incharge',
                    description: 'Overall incharge',
                    year_scope: null,
                    assignments: [{ effective_to: null, faculty: { id: 'f-20', full_name: 'Faculty 20', cabin: '85A6', email: 'faculty20@kare.ac.in', is_active: true } }],
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'procedures') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'p-bon',
                    title: 'Bonafide Certificate',
                    category: 'Certificates',
                    description: 'Bonafide flow',
                    steps: ['Submit request'],
                    required_documents: ['ID Card'],
                    responsible_faculty: null,
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  { id: 'd-bon', title: 'Bonafide Application Form', category: 'Forms', description: 'Bonafide PDF', storage_path: 'forms/b.pdf', original_filename: 'b.pdf', mime_type: 'application/pdf' },
                  { id: 'd-od', title: 'OD Request Form', category: 'Forms', description: 'OD PDF', storage_path: 'forms/od.pdf', original_filename: 'od.pdf', mime_type: 'application/pdf' },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
          limit: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    const availFormRes = await api.post<{ answer: string }>('/chat', { question: 'avaiable form' });
    expect(availFormRes.answer).toContain('Bonafide Application Form');
    expect(availFormRes.answer).toContain('OD Request Form');

    const formsBareRes = await api.post<{ answer: string }>('/chat', { question: 'forms' });
    expect(formsBareRes.answer).toContain('Bonafide Application Form');

    const myBatchRes = await api.post<{ answer: string }>('/chat', { question: 'my batch coordinator' });
    expect(myBatchRes.answer).toContain('2024 Batch Coordinator');
    expect(myBatchRes.answer).toContain('Faculty 18');
    expect(myBatchRes.answer).not.toContain('Class (24S01');
    expect(myBatchRes.answer).not.toContain('Faculty 16');

    const fuzzyProcRes = await api.post<{ answer: string }>('/chat', { question: 'bonafied procedur' });
    expect(fuzzyProcRes.answer).toContain('Bonafide Certificate');

    const fuzzyInchargeRes = await api.post<{ answer: string }>('/chat', { question: 'noncgpa incharage' });
    expect(fuzzyInchargeRes.answer).toContain('Non-CGPA Overall incharge');
    expect(fuzzyInchargeRes.answer).toContain('Faculty 20');

    // Faculty callers are rejected on /chat (Campus Assistant is student-only)
    vi.restoreAllMocks();
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-user-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'fac-user-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Faculty 1', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
          limit: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    await expect(api.post('/chat', { question: 'hi' })).rejects.toMatchObject({
      status: 403,
      message: 'Campus Assistant is available for student accounts only.',
    });
  });

  it('syncs faculty_profiles on user deactivation/activation, blocks self-deactivation, and deletes accounts cleanly', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });

    const facultyUpdates: Array<{ vals: Record<string, unknown>; col: string; valsList: unknown }> = [];
    const deletedFacCalls: string[] = [];

    const edgeSpy = vi.fn().mockResolvedValue({
      data: { results: [{ user_id: 'fac-u-1', status: 'deleted' }] },
      error: null,
    });
    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({ invoke: edgeSpy } as never);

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
            in: async (_col: string, ids: string[]) => ({
              data: ids.map((id) => ({ id, email: `${id}@kare.ac.in` })),
              error: null,
            }),
          }),
          update: () => ({
            eq: (_col: string, id: string) => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { id, email: 'faculty1@kare.ac.in' },
                  error: null,
                }),
              }),
            }),
            in: (_col: string, ids: string[]) => ({
              select: async () => ({
                data: ids.map((id) => ({ id, email: `${id}@kare.ac.in` })),
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          update: (vals: Record<string, unknown>) => ({
            in: async (col: string, list: unknown) => {
              facultyUpdates.push({ vals, col, valsList: list });
              return { data: [], error: null };
            },
          }),
          delete: () => ({
            in: async (_col: string, list: string[]) => {
              deletedFacCalls.push(...list);
              return { data: [], error: null };
            },
          }),
        } as never;
      }
      return {
        select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }),
      } as never;
    });

    // Block deactivating or deleting self
    await expect(api.patch('/users/admin-1/active?active=false', {})).rejects.toMatchObject({ status: 400 });
    await expect(api.delete('/users/admin-1')).rejects.toMatchObject({ status: 400 });

    // Single deactivate syncs faculty_profiles
    const deact = await api.patch<{ id: string; is_active: boolean }>('/users/fac-u-1/active?active=false', {});
    expect(deact).toEqual({ id: 'fac-u-1', is_active: false });
    expect(facultyUpdates.some((u) => u.vals.is_active === false && u.col === 'user_id')).toBe(true);

    // Bulk deactivate rejects self-only selection and syncs valid selections
    await expect(api.post('/users/bulk-deactivate', { user_ids: ['admin-1'] })).rejects.toMatchObject({ status: 400 });
    const bulkDeact = await api.post<{ count: number }>('/users/bulk-deactivate', { user_ids: ['fac-u-1', 'admin-1'] });
    expect(bulkDeact.count).toBe(1);

    // Delete single user calls Edge Function delete_users
    const delRes = await api.delete<{ deleted: boolean; authDeleted: boolean }>('/users/fac-u-1');
    expect(delRes.deleted).toBe(true);
    expect(delRes.authDeleted).toBe(true);
    expect(edgeSpy).toHaveBeenCalledWith('admin-create-users', {
      body: { action: 'delete_users', user_ids: ['fac-u-1'] },
    });
  });

  it('falls back cleanly when profiles UPDATE ... RETURNING hits SELECT RLS on deactivation', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });

    const fallbackUpdates: Array<{ active: unknown; id: string }> = [];
    const facultySyncs: unknown[] = [];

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
            in: async () => ({
              data: [{ id: 'fac-u-2', email: 'faculty2@kare.ac.in' }],
              error: null,
            }),
          }),
          update: (vals: Record<string, unknown>) => ({
            eq: (_col: string, id: string) => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: { message: 'new row violates row-level security policy for table "profiles"' },
                }),
              }),
              then: (resolve: (res: { error: null }) => void) => {
                fallbackUpdates.push({ active: vals.is_active, id });
                return Promise.resolve({ error: null }).then(resolve);
              },
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          update: (vals: Record<string, unknown>) => ({
            in: async (_col: string, list: unknown) => {
              facultySyncs.push({ vals, list });
              return { data: [], error: null };
            },
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await api.patch<{ id: string; is_active: boolean }>('/users/fac-u-2/active?active=false', {});
    expect(res).toEqual({ id: 'fac-u-2', is_active: false });
    expect(fallbackUpdates).toEqual([{ active: false, id: 'fac-u-2' }]);
    expect(facultySyncs.length).toBeGreaterThan(0);
  });
});
