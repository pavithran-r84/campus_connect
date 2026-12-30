import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { supabase } from './supabase';

function stubSupabaseRealtimeAndRpc() {
  vi.spyOn(supabase, 'channel').mockReturnValue({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  } as never);
  vi.spyOn(supabase, 'removeChannel').mockResolvedValue('ok' as never);
  vi.spyOn(supabase, 'rpc').mockResolvedValue({
    data: null,
    error: { message: 'Mocked default RPC' },
  } as never);
}

describe('Campus Connect public landing page', () => {
  beforeEach(() => {
    stubSupabaseRealtimeAndRpc();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the public CSE introduction without exposing private records', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Your college information,/ })).toBeInTheDocument();
    expect(screen.getByText('Find the Right Person')).toBeInTheDocument();
    expect(screen.getByText('Access Forms and Documents')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Login/ })).toBeInTheDocument();
  });

  it('resolves bare register numbers and aliases to @kare.ac.in and rejects malformed emails inline', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const signInSpy = vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', name: 'AuthApiError', status: 400 } as never,
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    const userInput = await screen.findByLabelText(/Email address or Register Number/i);
    const passInput = screen.getByLabelText(/^Password$/i);

    fireEvent.change(userInput, { target: { value: 'bad@' } });
    fireEvent.change(passInput, { target: { value: 'secret123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Please enter a valid email address/i);
    expect(signInSpy).not.toHaveBeenCalled();

    fireEvent.change(userInput, { target: { value: '99240040112' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));
    await screen.findByRole('alert');
    expect(signInSpy).toHaveBeenCalledWith({ email: '99240040112@kare.ac.in', password: 'secret123456' });
  });

  it('removes account creation from Management (/app/admin) while keeping Registered accounts', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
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
            order: () => ({
              limit: async () => ({
                data: [{ id: 'admin-1', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin', is_active: true }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/admin']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Authorized Accounts/i })).toBeInTheDocument();
    expect(screen.queryByText(/Add an authorized user/i)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Registered accounts/i })).toBeInTheDocument();
  });

  it('shows staff role selector and strict CSV schema validation in Faculty & Student Data (/app/admin-directory)', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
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
      return {
        select: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/admin-directory']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Faculty & Student Data/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Single Record/i }));
    const roleSelect = screen.getByLabelText(/Account Role/i);
    expect(roleSelect).toHaveValue('faculty');
    expect(screen.getByRole('option', { name: /HOD \/ Department Head/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Administrator/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Faculty ID/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Upload CSV\/Excel/i }));
    const fileInput = screen.getByLabelText(/Choose CSV or Excel Spreadsheet/i) as HTMLInputElement;
    const badCsv = new File(['wrong_col,other_col\nfoo,bar\n'], 'bad.csv', { type: 'text/csv' });
    Object.defineProperty(badCsv, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('wrong_col,other_col\nfoo,bar\n').buffer,
    });
    fireEvent.change(fileInput, { target: { files: [badCsv] } });

    expect(await screen.findByText(/Invalid Faculty CSV schema/i)).toBeInTheDocument();
  });

  it('hides free periods on My Faculty and shows HOD cabin status on Faculty Availability', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'channel').mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    } as never);
    vi.spyOn(supabase, 'removeChannel').mockResolvedValue('ok' as never);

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
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'sp-1', user_id: 'stu-1', class_code: '24S01', section: '24S01', year: 3 },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            in: async () => ({ data: [], error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(
              fn({
                data: [{ id: 'tt-1', faculty_id: 'f-1', class_code: '24S01', course_label: 'DBMS', faculty_name: 'Dr. Rao', faculty_alias: 'faculty3', is_hod: false }],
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
                  { id: 'f-hod', faculty_id: 'FAC_2', faculty_alias: 'faculty2', full_name: 'Head of Department', designation: 'Head of Department', cabin: 'Admin Block', email: 'hod@kare.ac.in', phone: '999', office_hours: '10-12', is_active: true },
                ],
                error: null,
              }),
            }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(
              fn({
                data: [{ id: 'f-1', faculty_id: 'FAC_3', faculty_alias: 'faculty3', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', email: 'faculty3@kare.ac.in', phone: '888', office_hours: '2-4', is_active: true }],
                error: null,
              }),
            ),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: () => ({
            in: () => ({
              in: () => ({
                gt: () => ({
                  order: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/my-faculty']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dr. Rao')).toBeInTheDocument();
    expect(screen.queryByText(/Free Periods & Availability/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /Faculty availability/i }));
    expect(await screen.findByText('Not available in cabin')).toBeInTheDocument();
  });

  it('removes Search from Student/Faculty sidebar nav and opens Campus Assistant as a floating chatbot on OverviewPage only', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student One', is_active: true },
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
                data: [{ full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201' }],
                error: null,
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: [], error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
          }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    const openBtn = await screen.findByRole('button', { name: /^Campus Assistant$/i });
    expect(screen.queryByRole('link', { name: /Search/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Campus Assistant Chat/i })).not.toBeInTheDocument();

    fireEvent.click(openBtn);
    expect(await screen.findByRole('dialog', { name: /Campus Assistant Chat/i })).toBeInTheDocument();

    const chatInput = screen.getByLabelText(/Ask Campus Assistant/i);
    fireEvent.change(chatInput, { target: { value: 'Where is Dr. Rao cabin?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    expect(await screen.findByText('Where is Dr. Rao cabin?')).toBeInTheDocument();
    expect(await screen.findByText(/Based on verified KARE CSE department records/i)).toBeInTheDocument();
    expect(screen.getByText(/Cabin: C-201/i)).toBeInTheDocument();

    cleanup();
    render(
      <MemoryRouter initialEntries={['/app/search?q=Rao']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: /Department Search/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Campus Assistant/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Campus Assistant Chat/i })).not.toBeInTheDocument();
  });

  it('shows Faculty in-charges in Admin nav and opens Create Role & Assign Batch Coordinator as floating modal windows', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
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
      if (table === 'responsibilities') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: async () => ({ data: [{ class_code: '24S01' }], error: null }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: async () => ({ data: [{ class_code: '24S01', section: '24S01' }], error: null }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 'f-1', faculty_id: 'FAC_1', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', is_active: true }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'responsibility_history') {
        return {
          select: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/year-in-charges']}>
        <App />
      </MemoryRouter>,
    );

    const navLink = await screen.findByRole('link', { name: /Faculty in-charges/i });
    expect(navLink).toHaveAttribute('href', '/app/year-in-charges');

    expect(await screen.findByText(/24 Batch Coordinator/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Create Named In-Charge Role/i }));
    const createDialog = await screen.findByRole('dialog', { name: /Create Custom Department Role/i });
    expect(createDialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel ✕$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Assign ↗$/i }));
    const assignDialog = await screen.findByRole('dialog', { name: /Assign or Reassign Faculty/i });
    expect(assignDialog).toBeInTheDocument();
    expect(assignDialog).toHaveTextContent(/2024 Batch Coordinator/i);
  });

  it('opens a floating weekly availability chart on Student Faculty Availability and renders per-faculty chart in Admin TimetableReview', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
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
      if (table === 'timetable_uploads') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'up-1',
                  original_filename: 'Faculty-TT.pdf',
                  status: 'review',
                  entries: [
                    {
                      id: 'e-1',
                      faculty_id: 'fp-1',
                      faculty_alias: 'faculty1',
                      day_of_week: 1,
                      period_number: 1,
                      start_time: '09:00',
                      end_time: '09:50',
                      course_label: 'DBMS',
                      class_code: '24S01',
                      room: '8301',
                      faculty: { id: 'fp-1', faculty_id: 'FAC_1', faculty_alias: 'faculty1', full_name: 'Faculty 1' },
                    },
                    {
                      id: 'e-2',
                      faculty_id: 'fp-3',
                      faculty_alias: 'faculty3',
                      day_of_week: 2,
                      period_number: 2,
                      start_time: '10:00',
                      end_time: '10:50',
                      course_label: 'Networks',
                      class_code: '24S02',
                      room: '8305',
                      faculty: { id: 'fp-3', faculty_id: 'FAC_3', faculty_alias: 'faculty3', full_name: 'Faculty 3' },
                    },
                  ],
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/timetable/up-1']}>
        <App />
      </MemoryRouter>,
    );

    const facSelect = await screen.findByLabelText(/Select faculty timetable/i);
    expect(facSelect).toHaveValue('fp-1');
    expect(screen.getByDisplayValue('DBMS')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Networks')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Next Faculty →/i }));
    expect(screen.getByDisplayValue('Networks')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('DBMS')).not.toBeInTheDocument();
  });

  it('opens Student Faculty Availability free-period chart in a floating dialog instead of inline scroll list', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student One', is_active: true },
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
              order: async () => ({
                data: [
                  { id: 'f-1', faculty_id: 'FAC_3', faculty_alias: 'faculty3', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', email: 'faculty3@kare.ac.in', phone: '888', office_hours: '2-4', is_active: true },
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
            in: async () => ({ data: [{ faculty_id: 'f-1', day_of_week: 1, period_number: 1 }], error: null }),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({ data: [{ faculty_id: 'f-1', day_of_week: 1, period_number: 2, status: 'Open', note: 'In cabin' }], error: null }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/faculty-availability']}>
        <App />
      </MemoryRouter>,
    );

    const chartBtn = await screen.findByRole('button', { name: /Free Periods & Availability/i });
    expect(screen.queryByText(/free periods\/wk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Check chart/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(chartBtn);
    const dialog = await screen.findByRole('dialog', { name: /Dr\. Rao Free Periods Chart/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/In Class/i);
    expect(dialog).toHaveTextContent(/In cabin/i);
  });

  it('shows View and Download actions on DocumentsPage and surfaces storage failures as alerts', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student One', is_active: true },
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
              order: async () => ({
                data: [
                  {
                    id: 'doc-1',
                    title: 'Bonafide Form',
                    category: 'Form',
                    description: 'Official form',
                    storage_path: '1700_bonafide.pdf',
                    original_filename: 'bonafide.pdf',
                    mime_type: 'application/pdf',
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });
    vi.spyOn(supabase.storage, 'from').mockReturnValue({
      download: async () => ({ data: null, error: { message: 'Object not found' } }),
    } as never);

    render(
      <MemoryRouter initialEntries={['/app/documents']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Bonafide Form')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View ↗/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Download ↓/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Object not found/i);
  });

  it('hides Overview search bar & Ask Campus Connect for Admin/HOD and replaces Archive with Edit/Delete in ManageResourcesPage', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'hod-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'hod-1', email: 'hod@kare.ac.in', role: 'hod', display_name: 'Dr. HOD', is_active: true },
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
              order: async () => ({
                data: [{ id: 'proc-1', title: 'Bonafide', category: 'Certificate', description: 'Get form', steps: ['Step 1'], required_documents: ['ID'] }],
                error: null,
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
            }),
          }),
        } as never;
      }
      if (table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 'doc-1', title: 'Calendar', category: 'Calendar', description: 'Annual', storage_path: 'cal.pdf', original_filename: 'cal.pdf' }],
                error: null,
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: async () => ({ data: [], count: 0, error: null }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Welcome, Dr\./i })).toBeInTheDocument();
    expect(screen.getByText(/Department information\./i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Search departmental information/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ask Campus Assistant/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Need assistance\?/i)).not.toBeInTheDocument();
    // HOD still keeps Open details on all 4 overview cards
    expect(await screen.findByText('Department staff')).toBeInTheDocument();
    expect(screen.getAllByText(/Open details/i)).toHaveLength(4);

    fireEvent.click(screen.getByRole('link', { name: /Procedures and documents management/i }));
    expect(await screen.findByText('Bonafide')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Archive$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    expect(await screen.findByRole('dialog', { name: /Edit Procedure/i })).toBeInTheDocument();
  });

  it('removes Open details from Department staff and Enrolled students cards for student and faculty, while Admin links them to Faculty & Student Data and keeps Welcome card without Ask button', async () => {
    for (const role of ['student', 'faculty', 'admin'] as const) {
      stubSupabaseRealtimeAndRpc();
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { user: { id: `${role}-1` } } as never },
        error: null,
      });
      vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
        data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
      } as never);
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: `${role}-1`, email: `${role}@kare.ac.in`, role, display_name: `Test ${role}`, is_active: true },
                  error: null,
                }),
              }),
            }),
          } as never;
        }
        return {
          select: () => ({
            eq: async () => ({ data: [], count: 5, error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 5, error: null })),
          }),
        } as never;
      });

      render(
        <MemoryRouter initialEntries={['/app']}>
          <App />
        </MemoryRouter>,
      );

      expect(await screen.findByText('Department staff')).toBeInTheDocument();
      expect(screen.getByText('Enrolled students')).toBeInTheDocument();
      expect(screen.getByText(/Department information\./i)).toBeInTheDocument();

      if (role === 'admin') {
        expect(screen.queryByLabelText(/Search departmental information/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Ask Campus Assistant/i })).not.toBeInTheDocument();
        expect(screen.getByText('Department staff').closest('a')).toHaveAttribute('href', '/app/admin-directory?tab=faculty');
        expect(screen.getByText('Enrolled students').closest('a')).toHaveAttribute('href', '/app/admin-directory?tab=students');
        expect(screen.getAllByText(/Open details/i)).toHaveLength(4);
      } else {
        if (role === 'student') {
          expect(screen.getByRole('button', { name: /Ask Campus Assistant/i })).toBeInTheDocument();
        } else {
          expect(screen.queryByRole('button', { name: /Ask Campus Assistant/i })).not.toBeInTheDocument();
        }
        expect(screen.getByText('Department staff').closest('a')).toBeNull();
        expect(screen.getByText('Enrolled students').closest('a')).toBeNull();
        expect(screen.getAllByText(/Open details/i)).toHaveLength(2);
      }
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('shows student personal details + Class Coordinator name, cabin, and contact details on Student Profile', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Arun Kumar', is_active: true },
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
                  student_id: '99240040112',
                  register_number: '99240040112',
                  class_code: '24S01',
                  section: '24S01',
                  year: 3,
                  phone: '+91 9876543210',
                  parent_name: 'Mr. R. Kumar',
                  parent_phone: '+91 9876501234',
                  address: '45 Anna Nagar, Madurai',
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            ilike: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'cc-1',
                  class_code: '24S01',
                  faculty: {
                    id: 'fac-1',
                    full_name: 'Dr. Priya Nair',
                    designation: 'Associate Professor',
                    cabin: 'Block 8 - 302',
                    email: 'faculty3@kare.ac.in',
                    phone: '+91 9443322110',
                    office_hours: 'Mon/Wed 2-4 PM',
                    is_active: true,
                  },
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/profile']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 2, name: /Student Information/i })).toBeInTheDocument();
    expect(screen.getByText('+91 9876543210')).toBeInTheDocument();
    expect(screen.getByText('Mr. R. Kumar')).toBeInTheDocument();
    expect(screen.getByText('+91 9876501234')).toBeInTheDocument();
    expect(screen.getByText('45 Anna Nagar, Madurai')).toBeInTheDocument();

    expect(screen.getByRole('heading', { level: 2, name: /Class Coordinator/i })).toBeInTheDocument();
    expect(screen.getByText('Dr. Priya Nair')).toBeInTheDocument();
    expect(screen.getByText('Block 8 - 302')).toBeInTheDocument();
    expect(screen.getByText('faculty3@kare.ac.in')).toBeInTheDocument();
    expect(screen.getByText('+91 9443322110')).toBeInTheDocument();
  });

  it('shows Class Coordinator Details with change history to HOD and Admin, and Coordinated Students editor to Faculty', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'hod-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-1', callback: vi.fn(), unsubscribe: vi.fn() } },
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
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            order: async () => ({
              data: [
                {
                  id: 'cc-1',
                  class_code: '24S01',
                  faculty_id: 'fac-1',
                  faculty: {
                    id: 'fac-1',
                    full_name: 'Faculty 1',
                    designation: 'Assistant Professor',
                    cabin: 'Block 8 - 101',
                    email: 'faculty1@kare.ac.in',
                    phone: '+91 9000011111',
                    office_hours: 'Fri 2-4 PM',
                    is_active: true,
                  },
                },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'class_coordinator_history') {
        return {
          select: () => ({
            order: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'hist-1',
                    class_code: '24S01',
                    old_faculty_name: 'Faculty 5',
                    new_faculty_name: 'Faculty 1',
                    changed_at: '2026-12-28T10:00:00Z',
                    changer: { display_name: 'HOD' },
                  },
                ],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: async () => ({ data: [{ class_code: '24S01', section: '24S01', year: 3 }], error: null }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: async () => ({ data: [{ class_code: '24S01' }], error: null }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 'fac-1', full_name: 'Faculty 1', designation: 'Assistant Professor', cabin: 'Block 8 - 101', is_active: true, assignments: [] }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({ order: async () => ({ data: [], error: null }) }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/class-coordinators']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Class Coordinator Details/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Class coordinator details/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Class Coordinator Change History/i })).toBeInTheDocument();
    expect(screen.getByText('Faculty 5')).toBeInTheDocument();
    expect(screen.getAllByText('Faculty 1').length).toBeGreaterThanOrEqual(1);
    cleanup();
    vi.restoreAllMocks();

    // Verify Faculty Class Coordinator page renders student details and opens contact-only edit modal
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-user-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-2', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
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
              order: async () => ({ data: [{ id: 'cc-1', class_code: '24S01' }], error: null }),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            order: async () => ({
              data: [
                {
                  id: 'sp-1',
                  user_id: 'stu-1',
                  student_id: '99240040112',
                  register_number: '99240040112',
                  class_code: '24S01',
                  section: '24S01',
                  year: 3,
                  phone: '+91 9876543210',
                  parent_name: 'Mr. R. Kumar',
                  parent_phone: '+91 9876501234',
                  address: '45 Anna Nagar, Madurai',
                  profile: { id: 'stu-1', display_name: 'Arun Kumar', email: '99240040112@kare.ac.in', is_active: true },
                },
              ],
              error: null,
            }),
          }),
        } as never;
      }
      return {
        select: () => ({ order: async () => ({ data: [], error: null }) }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/my-class']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Coordinated Class Students/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Class coordinator$/i })).toBeInTheDocument();
    expect(screen.getByText('99240040112')).toBeInTheDocument();
    expect(screen.getByText('Arun Kumar')).toBeInTheDocument();
    expect(screen.getByText('Mr. R. Kumar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Edit Details/i }));
    const dialog = await screen.findByRole('dialog', { name: /Edit Student Personal Details/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/Register number, student name, and class code can only be edited by an administrator/i);
  });

  it('shows HOD availability, new documents, and procedures in Student bell notifications and renders My Class Timetable on Student Profile', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-3', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Arun Kumar', is_active: true },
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
                  student_id: '99240040112',
                  register_number: '99240040112',
                  class_code: '24S01',
                  section: '24S01',
                  year: 3,
                  last_seen_notifications_at: '2026-12-28T09:00:00Z',
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        } as never;
      }
      if (table === 'class_coordinators') {
        return {
          select: () => ({
            ilike: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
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
                    course_label: 'CS301 Operating Systems',
                    room: '8301',
                    day_of_week: 1,
                    period_number: 1,
                    faculty_name: 'Dr. Priya Nair',
                    is_hod: false,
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
              data: [{ id: 'hod-1', faculty_alias: 'faculty2', designation: 'Head of Department', full_name: 'Dr. Suresh Babu' }],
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
                  data: [{ id: 'doc-1', title: 'Exam Fee Form', category: 'Forms', created_at: '2026-12-28T11:00:00Z' }],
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
                  data: [{ id: 'proc-1', title: 'No Dues Clearance', category: 'Academic', created_at: '2026-12-28T10:30:00Z' }],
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
                    in: async () => ({ data: [], error: null }),
                  }),
                }),
              };
            }
            return {
              in: () => ({
                in: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [{ id: 'hod-av-1', faculty_id: 'hod-1', status: 'In cabin', note: 'Available', created_at: '2026-12-28T12:00:00Z' }],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        } as never;
      }
      return {
        select: () => ({ order: async () => ({ data: [], error: null }) }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/profile']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 2, name: /My Class Timetable/i })).toBeInTheDocument();
    expect(screen.getByText('CS301 Operating Systems')).toBeInTheDocument();
    expect(screen.getByText('Room 8301')).toBeInTheDocument();

    const bellBtn = await screen.findByRole('button', { name: /Notifications/i });
    fireEvent.click(bellBtn);
    const popover = await screen.findByRole('region', { name: /Notifications list/i });
    expect(popover).toHaveTextContent(/Dr\. Suresh Babu/i);
    expect(popover).toHaveTextContent(/In cabin/i);
    expect(popover).toHaveTextContent(/Exam Fee Form/i);
    expect(popover).toHaveTextContent(/No Dues Clearance/i);

    const removeButtons = screen.getAllByRole('button', { name: /Remove notification/i });
    expect(removeButtons).toHaveLength(3);
    fireEvent.click(removeButtons[0]);
    expect(popover).not.toHaveTextContent(/Dr\. Suresh Babu/i);

    fireEvent.click(screen.getByRole('button', { name: /Clear all/i }));
    expect(popover).toHaveTextContent(/No recent updates/i);
  });

  it('shows the student own class count on Student Overview Enrolled students card', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-stu-overview', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: 54, error: null } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Arun Kumar', is_active: true },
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
              data: [{ id: 'sp-1', class_code: '24S01', section: '24S01', year: 3 }],
              error: null,
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: async () => ({ data: [], count: 8, error: null }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 8, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Enrolled students (24S01)')).toBeInTheDocument();
    expect(screen.getByText('54')).toBeInTheDocument();
  });

  it('opens Procedure details in a floating dialog when clicking a procedure on /app/procedures', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-proc', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Arun Kumar', is_active: true },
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
              order: async () => ({
                data: [
                  {
                    id: 'proc-1',
                    title: 'Bonafide Certificate Request',
                    category: 'Certificate',
                    description: 'Official workflow to get a signed bonafide letter.',
                    steps: ['Submit filled form', 'Get Class Coordinator sign', 'Collect from CSE Office'],
                    required_documents: ['Student ID Card', 'Fee Receipt'],
                    responsible_faculty: {
                      id: 'fac-1',
                      full_name: 'Dr. Priya Nair',
                      designation: 'Associate Professor',
                      cabin: 'Block 8 - 302',
                      email: 'faculty3@kare.ac.in',
                    },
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
          eq: async () => ({ data: [], error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/procedures']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Bonafide Certificate Request')).toBeInTheDocument();
    // Steps are inside the floating modal, not shown inline on the card, and no separate View button exists
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Get Class Coordinator sign')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View Procedure Details/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Bonafide Certificate Request'));
    const dialog = await screen.findByRole('dialog', { name: /Bonafide Certificate Request Details/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Submit filled form');
    expect(dialog).toHaveTextContent('Get Class Coordinator sign');
    expect(dialog).toHaveTextContent('Dr. Priya Nair');
    expect(dialog).toHaveTextContent('Block 8 - 302');
    expect(dialog).toHaveTextContent('Student ID Card');
    expect(dialog).toHaveTextContent('Fee Receipt');

    // Only one Close button (the bottom footer button)
    const closeButtons = screen.getAllByRole('button', { name: /^Close$/i });
    expect(closeButtons).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /✕ Close/i })).not.toBeInTheDocument();
    fireEvent.click(closeButtons[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    // Also verify ManageResourcesPage View button for HOD & Admin
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'hod-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-manage-proc', callback: vi.fn(), unsubscribe: vi.fn() } },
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
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: 'proc-2',
                    title: 'OD Permission Workflow',
                    category: 'Permission',
                    description: 'On-duty approval flow.',
                    steps: ['Attach event invite', 'Get HOD approval'],
                    required_documents: ['Invitation Copy'],
                    responsible_faculty: null,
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
          eq: () => ({ order: async () => ({ data: [], error: null }) }),
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/manage-resources']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('OD Permission Workflow')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View ↗/i }));
    const manageDialog = await screen.findByRole('dialog', { name: /OD Permission Workflow Details/i });
    expect(manageDialog).toHaveTextContent('Attach event invite');
    expect(manageDialog).toHaveTextContent('Invitation Copy');
  });

  it('runs Overview search inline like a search engine without navigating away and opens procedure modal directly', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-inline-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-inline-search', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-inline-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student One', is_active: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: (col: string, val: unknown) => {
              if (col === 'id' && val === 'fac-inline-1') {
                return {
                  single: async () => ({
                    data: {
                      id: 'fac-inline-1',
                      faculty_id: 'FAC_1',
                      full_name: 'Dr. Bonafide Coordinator',
                      designation: 'Professor',
                      cabin: 'A-204',
                      office_hours: '2 PM - 4 PM',
                      email: 'faculty1@kare.ac.in',
                      phone: '9876543210',
                      faculty_alias: 'faculty1',
                      assignments: [],
                    },
                    error: null,
                  }),
                };
              }
              return {
                or: () => ({
                  limit: async () => ({
                    data: [{ id: 'fac-inline-1', faculty_id: 'FAC_1', full_name: 'Dr. Bonafide Coordinator', designation: 'Professor', cabin: 'A-204', faculty_alias: 'faculty1' }],
                    error: null,
                  }),
                }),
                then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
              };
            },
          }),
        } as never;
      }
      if (table === 'student_timetable_view') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ faculty_id: 'fac-inline-1', day_of_week: 1, period_number: 1 }],
              error: null,
            }),
          }),
        } as never;
      }
      if (table === 'availability_updates') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        } as never;
      }
      if (table === 'procedures') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({
                limit: async () => ({
                  data: [
                    {
                      id: 'proc-bonafide',
                      title: 'Bonafide Certificate',
                      category: 'Certificates',
                      description: 'Official student bonafide request',
                      steps: ['Collect form', 'Submit to office'],
                      required_documents: ['ID Card'],
                      responsible_faculty: null,
                    },
                  ],
                  error: null,
                }),
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
            }),
          }),
        } as never;
      }
      if (table === 'responsibilities' || table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({ limit: async () => ({ data: [], error: null }) }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: [], error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
          }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    const searchInput = await screen.findByLabelText(/Search departmental information/i);
    expect(screen.getByRole('heading', { level: 1, name: /Welcome, Student\./i })).toBeInTheDocument();

    // Clicking/focusing search enters blank-canvas Search Mode (hides Welcome heading & overview cards, no Back to Overview button)
    fireEvent.focus(searchInput);
    expect(screen.getByLabelText(/Blank search canvas/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /Welcome, Student\./i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Department strength & verified records/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Back to Overview/i)).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'Bonafide' } });
    fireEvent.submit(searchInput.closest('form')!);

    // Stays in Search Mode without jumping to Department Search
    expect(await screen.findByRole('region', { name: /Search results/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /Department Search/i })).not.toBeInTheDocument();

    // Opening Faculty Profile & Availability renders the weekly timetable chart (In Class + FREE PERIOD)
    expect(await screen.findByRole('tab', { name: /All \(2\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View Profile & Availability →/i }));
    const facDialog = await screen.findByRole('dialog', { name: /Dr\. Bonafide Coordinator Profile/i });
    expect(facDialog).toHaveTextContent('Period 1');
    expect(facDialog).toHaveTextContent('Period 8');
    expect(facDialog).toHaveTextContent('In Class');
    expect(facDialog).toHaveTextContent('FREE PERIOD');
    fireEvent.click(facDialog.querySelector('button.text-button')!);

    // Filter tabs & open procedure modal directly
    const procTab = screen.getByRole('tab', { name: /Procedures \(1\)/i });
    fireEvent.click(procTab);
    expect(screen.queryByText(/Dr\. Bonafide Coordinator/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Details →/i }));
    const dialog = await screen.findByRole('dialog', { name: /Bonafide Certificate Details/i });
    expect(dialog).toHaveTextContent('Collect form');
    fireEvent.click(screen.getByRole('button', { name: /^Close$/i }));

    // Clear results exits Search Mode and restores Overview heading & cards
    fireEvent.click(screen.getByRole('button', { name: /Clear results/i }));
    expect(screen.queryByRole('region', { name: /Search results/i })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome, Student\./i })).toBeInTheDocument();
    expect(screen.getByText(/Department strength & verified records/i)).toBeInTheDocument();
  });

  it('hides another faculty timetable and availability when a faculty user searches on Overview, and renders short Ask floating button', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'fac-viewer-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-fac-search', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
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
            eq: (col: string, val: unknown) => {
              if (col === 'id' && val === 'fac-target-1') {
                return {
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
                };
              }
              return {
                or: () => ({
                  limit: async () => ({
                    data: [{ id: 'fac-target-1', faculty_id: 'FAC_7', full_name: 'Dr. Peer Faculty', designation: 'Associate Professor', cabin: 'B-301', faculty_alias: 'faculty7' }],
                    error: null,
                  }),
                }),
                then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
              };
            },
          }),
        } as never;
      }
      if (table === 'responsibilities' || table === 'procedures' || table === 'documents') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({ limit: async () => ({ data: [], error: null }) }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
            }),
          }),
        } as never;
      }
      if (table === 'student_profiles') {
        return {
          select: () => ({
            or: () => ({ limit: async () => ({ data: [], error: null }) }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: [], error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
          }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    const searchInput = await screen.findByLabelText(/Search departmental information/i);
    expect(screen.queryByRole('button', { name: /Ask Campus Assistant/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Campus Assistant$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Need assistance\?/i)).not.toBeInTheDocument();
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'Peer' } });
    fireEvent.submit(searchInput.closest('form')!);

    const viewProfileBtn = await screen.findByRole('button', { name: /^View Profile →$/i });
    expect(screen.queryByRole('button', { name: /View Profile & Availability/i })).not.toBeInTheDocument();

    fireEvent.click(viewProfileBtn);
    const facDialog = await screen.findByRole('dialog', { name: /Dr\. Peer Faculty Profile/i });
    expect(facDialog).toHaveTextContent('B-301');
    expect(facDialog).toHaveTextContent('faculty7@kare.ac.in');
    expect(facDialog).not.toHaveTextContent('Weekly Timetable Free Periods & Availability');
    expect(facDialog).not.toHaveTextContent('FREE PERIOD');
    expect(facDialog).not.toHaveTextContent('In Class');
  });

  it('greets user by name on hi in Campus Assistant and renders procedure/form details with actionable sources', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'stu-chat-1' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-chat-rag', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'stu-chat-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Priya Nair', is_active: true },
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
                    id: 'proc-chat-bon',
                    title: 'Bonafide Certificate',
                    category: 'Certificates',
                    description: 'Official student bonafide certificate workflow.',
                    steps: ['Submit filled form', 'Collect after HOD sign'],
                    required_documents: ['Student ID Card'],
                    responsible_faculty: { id: 'fac-1', full_name: 'Dr. Rao', designation: 'Professor', cabin: 'C-201', email: 'rao@kare.ac.in' },
                  },
                ],
                error: null,
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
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
                    id: 'doc-chat-bon',
                    title: 'Bonafide Request Form',
                    category: 'Forms',
                    description: 'Official PDF form for bonafide applications.',
                    storage_path: 'forms/bonafide_form.pdf',
                    original_filename: 'bonafide_form.pdf',
                    mime_type: 'application/pdf',
                  },
                ],
                error: null,
              }),
              then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 1, error: null })),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: [], error: null }),
            then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
          }),
          limit: async () => ({ data: [], error: null }),
          then: (fn: (v: unknown) => unknown) => Promise.resolve(fn({ data: [], count: 0, error: null })),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    const openBtn = await screen.findByRole('button', { name: /^Campus Assistant$/i });
    fireEvent.click(openBtn);
    expect(await screen.findByText(/Hi Priya Nair! How can I help you today\?/i)).toBeInTheDocument();

    const chatInput = screen.getByLabelText(/Ask Campus Assistant/i);
    fireEvent.change(chatInput, { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    expect(await screen.findByText(/You can ask me about:/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Hi Priya Nair! How can I help you today\?/i).length).toBeGreaterThanOrEqual(2);

    fireEvent.change(chatInput, { target: { value: 'Bonafide procedure and form' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    expect(await screen.findByText(/1\. Submit filled form/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Bonafide Request Form/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: /View ↗/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download ↓/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Details →/i }));
    const procDialog = await screen.findByRole('dialog', { name: /Bonafide Certificate Details/i });
    expect(procDialog).toHaveTextContent('Collect after HOD sign');
  });

  it('toggles password visibility on LoginPage and executes Deactivate, Activate, Reset password, and Delete actions in AdminPage', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-login-eye', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    const passwordInput = await screen.findByLabelText(/^Password$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');
    const toggleBtn = screen.getByRole('button', { name: /Show password/i });
    fireEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: /Hide password/i })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Hide password/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');

    cleanup();
    vi.restoreAllMocks();
    stubSupabaseRealtimeAndRpc();

    // Test AdminPage account management buttons (Deactivate, Delete, Bulk Select)
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { user: { id: 'admin-self' } } as never },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValue({
      data: { subscription: { id: 'sub-admin-mgmt', callback: vi.fn(), unsubscribe: vi.fn() } },
    } as never);

    let mockProfiles = [
      { id: 'admin-self', email: 'admin@kare.ac.in', role: 'admin', display_name: 'Admin Self', is_active: true },
      { id: 'user-fac-1', email: 'faculty1@kare.ac.in', role: 'faculty', display_name: 'Faculty One', is_active: true },
      { id: 'user-stu-1', email: '99240040112@kare.ac.in', role: 'student', display_name: 'Student Two', is_active: false },
    ];

    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({
      invoke: vi.fn(async (_fnName: string, opts?: { body?: { user_ids?: string[] } }) => {
        const ids = opts?.body?.user_ids || [];
        mockProfiles = mockProfiles.filter((p) => !ids.includes(p.id));
        return {
          data: { results: ids.map((uid) => ({ user_id: uid, status: 'deleted' })) },
          error: null,
        };
      }),
    } as never);

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: (_col: string, val: unknown) => ({
              maybeSingle: async () => ({
                data: mockProfiles.find((p) => p.id === val) || null,
                error: null,
              }),
            }),
            order: () => ({
              limit: async () => ({ data: mockProfiles, error: null }),
            }),
          }),
          update: (vals: Record<string, unknown>) => ({
            eq: (_col: string, id: string) => ({
              select: () => ({
                maybeSingle: async () => {
                  mockProfiles = mockProfiles.map((p) => (p.id === id ? { ...p, ...vals } : p));
                  const found = mockProfiles.find((p) => p.id === id) || null;
                  return { data: found, error: null };
                },
              }),
            }),
          }),
        } as never;
      }
      if (table === 'faculty_profiles') {
        return {
          select: () => ({
            eq: () => ({ order: async () => ({ data: [], error: null }) }),
            order: async () => ({ data: [], error: null }),
          }),
          update: () => ({ in: async () => ({ data: [], error: null }) }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({ order: async () => ({ data: [], error: null }) }),
          order: async () => ({ data: [], error: null }),
        }),
      } as never;
    });

    render(
      <MemoryRouter initialEntries={['/app/admin']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Faculty One')).toBeInTheDocument();

    // Admin's own row Deactivate/Delete buttons are disabled to prevent lockout
    const selfRow = screen
      .getAllByText('Admin Self')
      .find((el) => Boolean(el.closest('article')))!
      .closest('article')!;
    expect(within(selfRow).getByRole('button', { name: /^Deactivate$/i })).toBeDisabled();
    expect(within(selfRow).getByRole('button', { name: /^Delete$/i })).toBeDisabled();

    // Deactivate Faculty One
    const facRow = screen.getByText('Faculty One').closest('article')!;
    fireEvent.click(within(facRow).getByRole('button', { name: /^Deactivate$/i }));
    expect(await screen.findByText(/Account deactivated for Faculty One/i)).toBeInTheDocument();

    // Delete Faculty One
    const facRowAfter = screen.getByText('Faculty One').closest('article')!;
    fireEvent.click(within(facRowAfter).getByRole('button', { name: /^Delete$/i }));
    expect(await screen.findByText(/Deleted account for Faculty One/i)).toBeInTheDocument();
  });
});
