import { supabase, UserRole } from './supabase';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface User {
  id: string;
  email: string;
  role: UserRole;
  display_name: string;
}

export interface RecordItem {
  id?: string | number;
  [key: string]: unknown;
}

export function recordsFrom(value: unknown): RecordItem[] {
  if (Array.isArray(value)) return value as RecordItem[];
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['items', 'results', 'data', 'faculty', 'responsibilities', 'services', 'documents', 'procedures', 'notifications']) {
      if (Array.isArray(record[key])) return record[key] as RecordItem[];
    }
  }
  return [];
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function recordTitle(record: RecordItem): string {
  for (const key of ['display_name', 'name', 'title', 'full_name', 'email', 'filename', 'original_filename']) {
    if (typeof record[key] === 'string' && record[key]) return record[key] as string;
  }
  return record.id !== undefined ? `Record ${record.id}` : 'Untitled record';
}

export const PERIOD_SLOTS = [
  { period: 1, start: '09:00', end: '09:50', label: 'Period 1 (09:00 - 09:50)' },
  { period: 2, start: '09:50', end: '10:40', label: 'Period 2 (09:50 - 10:40)' },
  { period: 3, start: '10:55', end: '11:45', label: 'Period 3 (10:55 - 11:45)' },
  { period: 4, start: '11:45', end: '12:35', label: 'Period 4 (11:45 - 12:35)' },
  { period: 5, start: '13:30', end: '14:20', label: 'Period 5 (01:30 - 02:20)' },
  { period: 6, start: '14:20', end: '15:10', label: 'Period 6 (02:20 - 03:10)' },
  { period: 7, start: '15:25', end: '16:15', label: 'Period 7 (03:25 - 04:15)' },
  { period: 8, start: '16:15', end: '17:00', label: 'Period 8 (04:15 - 05:00)' },
];

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Helper to get active user profile
async function getCurrentUserProfile(): Promise<User | null> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    throw new ApiError(sessionError.message, 401);
  }
  if (!session?.user) return null;

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error) {
    console.error('Database error loading profile:', error);
    throw new ApiError(`Error loading profile: ${error.message}`, 500);
  }

  if (!profile) {
    await supabase.auth.signOut();
    throw new ApiError('Account not provisioned, contact admin', 403);
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    throw new ApiError('Your account has been deactivated.', 403);
  }

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    display_name: profile.display_name,
  };
}

// Download helper using Supabase storage directly
export async function downloadStorageDocument(storagePath: string, filename: string): Promise<void> {
  const { data, error } = await supabase.storage.from('documents').download(storagePath);
  if (error || !data) {
    throw new Error(error?.message || 'Could not download document from storage.');
  }
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'document.pdf';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Core API Router communicating directly with Supabase
export const api = {
  downloadDocument: downloadStorageDocument,

  async get<T>(path: string): Promise<T> {
    const [route, queryStr] = path.split('?');
    const params = new URLSearchParams(queryStr || '');

    // 1. Auth current user
    if (route === '/auth/me') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);
      return user as unknown as T;
    }

    // 2. Department Overview Counts (Active students, staff, procedures, documents)
    if (route === '/overview/counts') {
      const [facRes, stuRes, procRes, docRes] = await Promise.all([
        supabase.from('faculty_profiles').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('student_profiles').select('*', { count: 'exact', head: true }),
        supabase.from('procedures').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('documents').select('*', { count: 'exact', head: true }).eq('is_active', true),
      ]);

      return {
        active_faculty: facRes.count || 0,
        active_students: stuRes.count || 0,
        active_procedures: procRes.count || 0,
        active_documents: docRes.count || 0,
      } as unknown as T;
    }

    // 3. Student: "My faculty"
    if (route === '/student/my-faculty') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      // Fetch student profile
      const { data: stu } = await supabase
        .from('student_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!stu || !stu.year) {
        return {
          class_info: stu ? { year: stu.year, section: stu.section } : null,
          faculty: [],
        } as unknown as T;
      }

      // Find published timetable entries for this class
      // Class matches year and section (e.g., class_name matches year/section)
      const { data: publishedUploads } = await supabase
        .from('timetable_uploads')
        .select('id')
        .eq('status', 'published');

      const uploadIds = (publishedUploads || []).map((u) => u.id);
      let classEntries: RecordItem[] = [];

      if (uploadIds.length > 0) {
        const { data: entries } = await supabase
          .from('timetable_entries')
          .select(`
            id, upload_id, faculty_id, day_of_week, period_number, start_time, end_time, course_label, class_name, room_number,
            faculty:faculty_profiles(id, faculty_id, full_name, designation, email, phone, cabin, is_active, user_id)
          `)
          .in('upload_id', uploadIds);

        // Filter for student's class
        const yearStr = String(stu.year);
        const secStr = (stu.section || '').toUpperCase();
        classEntries = (entries || []).filter((e) => {
          if (!e.class_name) return true; // fallback if general
          const c = e.class_name.toUpperCase();
          const matchesYear = c.includes(yearStr) || (stu.year === 1 && c.includes('I')) || (stu.year === 2 && c.includes('II')) || (stu.year === 3 && c.includes('III')) || (stu.year === 4 && c.includes('IV'));
          const matchesSec = !secStr || c.includes(secStr);
          return matchesYear && matchesSec;
        });
      }

      // Group by faculty
      const facultyMap = new Map<string, RecordItem>();
      for (const entry of classEntries) {
        const f = entry.faculty as RecordItem;
        if (!f || f.is_active === false) continue;
        const facId = String(f.id);

        if (!facultyMap.has(facId)) {
          // Check if HOD
          const isHod = String(f.designation || '').toLowerCase().includes('head') || String(f.designation || '').toLowerCase().includes('hod');

          facultyMap.set(facId, {
            id: f.id,
            faculty_id: f.faculty_id,
            name: isHod ? 'HOD' : f.full_name,
            cabin: f.cabin || 'Not recorded',
            email: isHod ? 'hod.cse@institution.edu' : f.email,
            phone: isHod ? 'Department Office' : f.phone,
            is_hod: isHod,
            subjects: new Set<string>(),
            all_taught_periods: new Set<string>(),
          });
        }

        const facData = facultyMap.get(facId)!;
        if (entry.course_label) (facData.subjects as Set<string>).add(String(entry.course_label));
      }

      // For non-HOD faculty, compute free periods and current reported availability
      const facultyList = Array.from(facultyMap.values());
      const now = new Date().toISOString();

      const result = await Promise.all(
        facultyList.map(async (fac) => {
          const subjects = Array.from(fac.subjects as Set<string>).join(', ') || 'CSE Department Subject';

          if (fac.is_hod) {
            // Rule D7: Do not reveal HOD's full schedule or other free periods to students
            return {
              id: fac.id,
              faculty_id: fac.faculty_id,
              name: fac.name,
              cabin: fac.cabin,
              email: fac.email,
              phone: fac.phone,
              subject: subjects,
              is_hod: true,
              free_periods: [],
            };
          }

          // Fetch all taught entries for this faculty across all classes
          const { data: allTaught } = await supabase
            .from('timetable_entries')
            .select('day_of_week, period_number, start_time, end_time')
            .eq('faculty_id', fac.id)
            .in('upload_id', uploadIds);

          const taughtSlots = new Set<string>();
          (allTaught || []).forEach((e) => {
            if (e.period_number) taughtSlots.add(`${e.day_of_week}_${e.period_number}`);
          });

          // Fetch recent availability updates
          const { data: availList } = await supabase
            .from('availability_updates')
            .select('*')
            .eq('faculty_id', fac.id)
            .order('created_at', { ascending: false });

          // Build free periods (Mon-Sat, 8 periods)
          const freePeriods = [];
          for (let day = 0; day < 6; day++) {
            for (let p = 1; p <= 8; p++) {
              const key = `${day}_${p}`;
              if (!taughtSlots.has(key)) {
                // Period is free!
                const slotInfo = PERIOD_SLOTS[p - 1];
                // Check if there is reported availability
                const update = (availList || []).find((a) => {
                  if (a.day_of_week === day && a.period_number === p) return true;
                  if (a.starts_at && a.expires_at && a.starts_at <= now && a.expires_at > now) return true;
                  return false;
                });

                let status = 'Not reported';
                let note = '';
                if (update) {
                  status = update.status === 'open' || update.status === 'Open' ? 'Open' : update.status === 'busy' || update.status === 'Busy' ? 'Busy' : update.status;
                  note = update.note || update.message || '';
                }

                freePeriods.push({
                  day: DAYS_OF_WEEK[day],
                  day_of_week: day,
                  period: p,
                  time: `${slotInfo.start} - ${slotInfo.end}`,
                  status,
                  note,
                });
              }
            }
          }

          return {
            id: fac.id,
            faculty_id: fac.faculty_id,
            name: fac.name,
            cabin: fac.cabin,
            email: fac.email,
            phone: fac.phone,
            subject: subjects,
            is_hod: false,
            free_periods: freePeriods,
          };
        })
      );

      return {
        class_info: { year: stu.year, section: stu.section },
        faculty: result,
      } as unknown as T;
    }

    // 4. Student Notifications
    if (route === '/student/notifications') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { data: stu } = await supabase
        .from('student_profiles')
        .select('id, year, section, last_seen_notifications_at')
        .eq('user_id', user.id)
        .maybeSingle();

      const lastSeen = stu?.last_seen_notifications_at || '1970-01-01T00:00:00Z';

      // Get published timetable entries for student class
      const { data: publishedUploads } = await supabase
        .from('timetable_uploads')
        .select('id')
        .eq('status', 'published');

      const uploadIds = (publishedUploads || []).map((u) => u.id);
      let facultyIds: string[] = [];

      if (uploadIds.length > 0 && stu?.year) {
        const { data: entries } = await supabase
          .from('timetable_entries')
          .select('faculty_id, class_name')
          .in('upload_id', uploadIds);

        const yearStr = String(stu.year);
        const secStr = (stu.section || '').toUpperCase();
        facultyIds = (entries || [])
          .filter((e) => {
            if (!e.class_name) return true;
            const c = e.class_name.toUpperCase();
            return c.includes(yearStr) && (!secStr || c.includes(secStr));
          })
          .map((e) => e.faculty_id);
      }

      // Query availability updates for student's faculty
      let updatesQuery = supabase
        .from('availability_updates')
        .select(`
          id, faculty_id, status, message, note, day_of_week, period_number, starts_at, expires_at, created_at,
          faculty:faculty_profiles(full_name, cabin)
        `)
        .order('created_at', { ascending: false })
        .limit(25);

      if (facultyIds.length > 0) {
        updatesQuery = updatesQuery.in('faculty_id', facultyIds);
      }

      const { data: updates, error } = await updatesQuery;
      if (error) throw new ApiError(error.message, 500);

      const notifications = (updates || []).map((u) => {
        const fac = (Array.isArray(u.faculty) ? u.faculty[0] : u.faculty) as unknown as RecordItem;
        const facName = fac?.full_name || 'Faculty';
        const dayStr = u.day_of_week !== null && u.day_of_week !== undefined ? DAYS_OF_WEEK[u.day_of_week] : '';
        const periodStr = u.period_number ? `Period ${u.period_number}` : '';
        const slotText = [dayStr, periodStr].filter(Boolean).join(' ');

        return {
          id: u.id,
          faculty_name: facName,
          period_text: slotText || 'Free Period',
          status: u.status,
          note: u.note || u.message || '',
          created_at: u.created_at,
          is_unread: u.created_at > lastSeen,
        };
      });

      const unreadCount = notifications.filter((n) => n.is_unread).length;
      return { notifications, unread_count: unreadCount } as unknown as T;
    }

    // 5. In-Charges (Year coordinators and Other in-charges)
    if (route === '/in-charges') {
      const { data: respList, error } = await supabase
        .from('responsibilities')
        .select(`
          id, name, description, year_scope, is_year_coordinator, is_active,
          assignments:faculty_responsibilities(
            effective_from, effective_to,
            faculty:faculty_profiles(id, faculty_id, full_name, email, phone, cabin, office_hours, is_active)
          )
        `)
        .eq('is_active', true)
        .order('name');

      if (error) throw new ApiError(error.message, 500);

      const yearCoordinators: RecordItem[] = [];
      const otherInCharges: RecordItem[] = [];

      for (const r of respList || []) {
        const activeAssignment = (r.assignments || []).find((a: RecordItem) => (a.faculty as RecordItem)?.is_active);
        const fac = activeAssignment?.faculty as RecordItem | undefined;

        const item = {
          id: r.id,
          name: r.name,
          description: r.description,
          year_scope: r.year_scope,
          is_year_coordinator: r.is_year_coordinator,
          faculty_id: fac?.id,
          faculty_name: fac?.full_name || 'Unassigned',
          cabin: fac?.cabin || '—',
          email: fac?.email || '—',
          phone: fac?.phone || '—',
          office_hours: fac?.office_hours || '—',
        };

        if (r.is_year_coordinator && r.year_scope) {
          yearCoordinators.push(item);
        } else {
          otherInCharges.push(item);
        }
      }

      // Sort year coordinators by 1..4
      yearCoordinators.sort((a, b) => Number(a.year_scope) - Number(b.year_scope));

      return {
        year_coordinators: yearCoordinators,
        other_in_charges: otherInCharges,
      } as unknown as T;
    }

    // 6. Procedures
    if (route === '/procedures') {
      const { data, error } = await supabase
        .from('procedures')
        .select(`
          *,
          responsible_faculty:faculty_profiles(id, full_name, designation, cabin, email)
        `)
        .eq('is_active', true)
        .order('title');

      if (error) throw new ApiError(error.message, 500);
      return (data || []) as unknown as T;
    }

    // 7. Documents
    if (route === '/documents') {
      const { data, error } = await supabase
        .from('documents')
        .select('*')
        .eq('is_active', true)
        .order('title');

      if (error) throw new ApiError(error.message, 500);
      return (data || []) as unknown as T;
    }

    // 8. Faculty: "My timetable" & Profile
    if (route === '/faculty/my-schedule') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      // Find faculty profile linked to this user
      const { data: fac } = await supabase
        .from('faculty_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!fac) {
        return {
          faculty: null,
          grid: [],
          free_slots: [],
        } as unknown as T;
      }

      // Fetch published timetable entries for this faculty
      const { data: publishedUploads } = await supabase
        .from('timetable_uploads')
        .select('id')
        .eq('status', 'published');

      const uploadIds = (publishedUploads || []).map((u) => u.id);
      let entries: RecordItem[] = [];

      if (uploadIds.length > 0) {
        const { data: eList } = await supabase
          .from('timetable_entries')
          .select('*')
          .eq('faculty_id', fac.id)
          .in('upload_id', uploadIds);
        entries = eList || [];
      }

      // Fetch faculty's recent availability updates
      const { data: availList } = await supabase
        .from('availability_updates')
        .select('*')
        .eq('faculty_id', fac.id)
        .order('created_at', { ascending: false });

      // Build 6 days x 8 periods grid
      const grid = [];
      const freeSlots = [];

      for (let day = 0; day < 6; day++) {
        const dayRow = [];
        for (let p = 1; p <= 8; p++) {
          const taught = entries.find((e) => e.day_of_week === day && e.period_number === p);
          const slotInfo = PERIOD_SLOTS[p - 1];

          if (taught) {
            dayRow.push({
              day_of_week: day,
              period: p,
              is_taught: true,
              class_name: taught.class_name || 'Class',
              subject: taught.course_label || 'Subject',
              room: taught.room_number || 'Room',
              time: `${slotInfo.start} - ${slotInfo.end}`,
            });
          } else {
            // Free period
            const currentAvail = (availList || []).find((a) => a.day_of_week === day && a.period_number === p);
            const slotData = {
              day_of_week: day,
              day_name: DAYS_OF_WEEK[day],
              period: p,
              is_taught: false,
              time: `${slotInfo.start} - ${slotInfo.end}`,
              status: currentAvail?.status || 'Not reported',
              note: currentAvail?.note || currentAvail?.message || '',
              availability_id: currentAvail?.id,
            };
            dayRow.push(slotData);
            freeSlots.push(slotData);
          }
        }
        grid.push({ day_name: DAYS_OF_WEEK[day], day_of_week: day, periods: dayRow });
      }

      return {
        faculty: fac,
        grid,
        free_slots: freeSlots,
      } as unknown as T;
    }

    // 9. Faculty: "Profile and responsibilities"
    if (route === '/faculty/my-profile') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { data: fac, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            effective_from, effective_to,
            responsibility:responsibilities(*)
          )
        `)
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) throw new ApiError(error.message, 500);

      const responsibilities = (fac?.assignments || [])
        .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
        .map((a: RecordItem) => a.responsibility as RecordItem);

      return { faculty: fac, responsibilities } as unknown as T;
    }

    // 10. HOD: Overall Staff and Students breakdown
    if (route === '/hod/staff-students') {
      const [facultyRes, studentsRes] = await Promise.all([
        supabase.from('faculty_profiles').select('id, full_name, designation, is_active').order('designation'),
        supabase.from('student_profiles').select('id, student_id, year, section'),
      ]);

      const staff = (facultyRes.data || []).filter((f) => f.is_active);
      const students = studentsRes.data || [];

      // Breakdown staff by designation
      const staffByDesignation: Record<string, number> = {};
      staff.forEach((f) => {
        const des = f.designation || 'Other / Not Assigned';
        staffByDesignation[des] = (staffByDesignation[des] || 0) + 1;
      });

      // Breakdown students by year
      const studentsByYear: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0 };
      const studentsBySection: Record<string, number> = {};

      students.forEach((s) => {
        const yr = String(s.year || 'Other');
        studentsByYear[yr] = (studentsByYear[yr] || 0) + 1;
        if (s.section) {
          const key = `Year ${s.year || '?'} - Sec ${s.section}`;
          studentsBySection[key] = (studentsBySection[key] || 0) + 1;
        }
      });

      return {
        staff_total: staff.length,
        staff_by_designation: staffByDesignation,
        students_total: students.length,
        students_by_year: studentsByYear,
        students_by_section: studentsBySection,
      } as unknown as T;
    }

    // 11. Today's Reported Availability for All Faculty (HOD & Faculty overview)
    if (route === '/availability/all') {
      const { data: facultyList, error: fErr } = await supabase
        .from('faculty_profiles')
        .select(`
          id, faculty_id, full_name, designation, cabin,
          updates:availability_updates(*)
        `)
        .eq('is_active', true)
        .order('full_name');

      if (fErr) throw new ApiError(fErr.message, 500);

      const today = new Date().getDay(); // 0 is Sunday, 1 is Monday...
      const mappedToday = today === 0 ? 6 : today - 1; // map to 0..5 (Mon..Sat)

      const list = (facultyList || []).map((f) => {
        const activeUpdates = (f.updates || []).filter((u: RecordItem) => {
          if (u.day_of_week === mappedToday) return true;
          return u.status === 'open' || u.status === 'Open' || u.status === 'busy' || u.status === 'Busy';
        });

        return {
          id: f.id,
          faculty_id: f.faculty_id,
          full_name: f.full_name,
          designation: f.designation || 'Faculty',
          cabin: f.cabin || 'Not recorded',
          updates: activeUpdates,
        };
      });

      return list as unknown as T;
    }

    // 12. Faculty list
    if (route === '/faculty') {
      const user = await getCurrentUserProfile();
      const { data: faculty, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            id, effective_from, effective_to,
            responsibility:responsibilities(*)
          ),
          availability:availability_updates(*),
          timetable_entries(
            id, day_of_week, start_time, end_time, course_label,
            upload:timetable_uploads(*)
          )
        `)
        .eq('is_active', true)
        .order('full_name');

      if (error) throw new ApiError(error.message, 500);

      const mapped = (faculty || []).map((f) => ({
        id: f.id,
        faculty_id: f.faculty_id,
        full_name: f.full_name,
        designation: f.designation,
        email: f.email,
        phone: f.phone,
        cabin: f.cabin,
        office_hours: f.office_hours,
        bio: f.bio,
        is_self: user !== null && f.user_id === user.id,
        responsibilities: (f.assignments || [])
          .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
          .map((a: RecordItem) => a.responsibility as RecordItem),
      }));

      return mapped as unknown as T;
    }

    // 13. Single faculty detail
    if (route.startsWith('/faculty/')) {
      const id = route.replace('/faculty/', '');
      const user = await getCurrentUserProfile();
      const { data: f, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            id, effective_from, effective_to,
            responsibility:responsibilities(*)
          )
        `)
        .eq('id', id)
        .single();

      if (error || !f) throw new ApiError('Faculty member not found', 404);

      return {
        ...f,
        is_self: user !== null && f.user_id === user.id,
        responsibilities: (f.assignments || [])
          .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
          .map((a: RecordItem) => a.responsibility as RecordItem),
      } as unknown as T;
    }

    // 14. Timetable Uploads list
    if (route === '/timetables') {
      const { data: uploads, error } = await supabase
        .from('timetable_uploads')
        .select(`
          *,
          entries:timetable_entries(count)
        `)
        .order('uploaded_at', { ascending: false });

      if (error) throw new ApiError(error.message, 500);
      const mapped = (uploads || []).map((u) => ({
        id: u.id,
        original_filename: u.original_filename,
        status: u.status,
        uploaded_at: u.uploaded_at,
        processing_message: u.processing_message,
        entry_count: Array.isArray(u.entries) ? u.entries[0]?.count || 0 : 0,
      }));
      return mapped as unknown as T;
    }

    // 15. Single Timetable Review
    if (route.startsWith('/timetables/')) {
      const id = route.replace('/timetables/', '');
      const { data: upload, error } = await supabase
        .from('timetable_uploads')
        .select(`
          *,
          entries:timetable_entries(
            id, day_of_week, period_number, start_time, end_time, course_label, class_name, room_number,
            faculty:faculty_profiles(faculty_id, full_name)
          )
        `)
        .eq('id', id)
        .single();

      if (error || !upload) throw new ApiError('Timetable upload not found', 404);

      return {
        id: upload.id,
        original_filename: upload.original_filename,
        status: upload.status,
        uploaded_at: upload.uploaded_at,
        processing_message: upload.processing_message,
        entries: (upload.entries || []).map((e: RecordItem) => ({
          id: e.id,
          faculty_id: (e.faculty as RecordItem)?.faculty_id || '',
          faculty_name: (e.faculty as RecordItem)?.full_name || '',
          day_of_week: e.day_of_week,
          period_number: e.period_number,
          start_time: String(e.start_time || '').slice(0, 5),
          end_time: String(e.end_time || '').slice(0, 5),
          course_label: e.course_label,
          class_name: e.class_name,
          room_number: e.room_number,
        })),
      } as unknown as T;
    }

    // 16. Admin Overview
    if (route === '/admin/overview') {
      const [facRes, stuRes, procRes, docRes, ttReviewRes] = await Promise.all([
        supabase.from('faculty_profiles').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('student_profiles').select('*', { count: 'exact', head: true }),
        supabase.from('procedures').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('documents').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('timetable_uploads').select('*', { count: 'exact', head: true }).eq('status', 'review'),
      ]);

      return {
        active_faculty: facRes.count || 0,
        active_students: stuRes.count || 0,
        active_procedures: procRes.count || 0,
        active_documents: docRes.count || 0,
        pending_timetable_reviews: ttReviewRes.count || 0,
      } as unknown as T;
    }

    // 17. Users list (Admin)
    if (route === '/users') {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) throw new ApiError(error.message, 500);
      return data as unknown as T;
    }

    // 18. Search (Role-based filtering)
    if (route === '/search') {
      const q = params.get('q') || '';
      if (!q.trim()) return { query: q, results: [] } as unknown as T;

      const user = await getCurrentUserProfile();
      const term = `%${q.trim()}%`;

      const [fac, proc, doc] = await Promise.all([
        supabase.from('faculty_profiles').select('id, full_name, designation, cabin').eq('is_active', true).or(`full_name.ilike.${term},designation.ilike.${term},cabin.ilike.${term}`).limit(10),
        supabase.from('procedures').select('id, title, category, description').eq('is_active', true).or(`title.ilike.${term},category.ilike.${term},description.ilike.${term}`).limit(10),
        supabase.from('documents').select('id, title, category, storage_path').eq('is_active', true).or(`title.ilike.${term},category.ilike.${term}`).limit(10),
      ]);

      const results = [
        ...(fac.data || []).map((i) => ({ type: 'faculty', id: i.id, title: i.full_name, detail: `${i.designation || 'Faculty'} · ${i.cabin || 'Cabin not recorded'}` })),
        ...(proc.data || []).map((i) => ({ type: 'procedure', id: i.id, title: i.title, detail: `${i.category} · ${i.description || 'Verified Procedure'}` })),
        ...(doc.data || []).map((i) => ({ type: 'document', id: i.id, title: i.title, detail: `${i.category} · Official Document`, storage_path: i.storage_path })),
      ];

      // Faculty, HOD, and Admin can search students
      if (user && user.role !== 'student') {
        const { data: students } = await supabase
          .from('student_profiles')
          .select('id, student_id, year, section, profile:profiles(display_name, email)')
          .or(`student_id.ilike.${term}`)
          .limit(10);

        (students || []).forEach((s) => {
          const prof = (Array.isArray(s.profile) ? s.profile[0] : s.profile) as unknown as RecordItem;
          results.push({
            type: 'student',
            id: s.id,
            title: String(prof?.display_name || s.student_id || 'Student'),
            detail: `Roll: ${s.student_id || '—'} · Year ${s.year || '—'} Sec ${s.section || '—'}`,
          });
        });
      }

      // HOD and Admin can also search in-charges/responsibilities
      if (user && (user.role === 'hod' || user.role === 'admin')) {
        const { data: resps } = await supabase
          .from('responsibilities')
          .select('id, name, description')
          .eq('is_active', true)
          .or(`name.ilike.${term},description.ilike.${term}`)
          .limit(10);

        (resps || []).forEach((r) => {
          results.push({
            type: 'responsibility',
            id: r.id,
            title: r.name,
            detail: r.description || 'Department responsibility',
          });
        });
      }

      return { query: q, results } as unknown as T;
    }

    throw new ApiError(`Endpoint GET ${path} not implemented`, 404);
  },

  async post<T>(path: string, body?: unknown): Promise<T> {
    const [route] = path.split('?');

    // 1. Login
    if (route === '/auth/login') {
      const { email, password } = (body as Record<string, string>) || {};
      if (!email || !password) {
        throw new ApiError('Email and password are required', 400);
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) throw new ApiError(error.message, 401);
      if (!data.session?.user) {
        throw new ApiError('Authentication succeeded but session could not be established', 401);
      }

      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('User profile could not be loaded', 500);
      return user as unknown as T;
    }

    // 2. Logout
    if (route === '/auth/logout') {
      await supabase.auth.signOut();
      return undefined as unknown as T;
    }

    // 3. Mark Student Notifications as Read
    if (route === '/student/notifications/mark-read') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { error } = await supabase
        .from('student_profiles')
        .update({ last_seen_notifications_at: new Date().toISOString() })
        .eq('user_id', user.id);

      if (error) throw new ApiError(error.message, 400);
      return { success: true } as unknown as T;
    }

    // 4. Update or report Faculty Availability
    if (route === '/faculty/availability') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const payload = body as {
        day_of_week: number;
        period_number: number;
        status: string;
        note?: string;
        is_recurring?: boolean;
      };

      // Get faculty ID
      const { data: fac } = await supabase
        .from('faculty_profiles')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!fac) throw new ApiError('Faculty profile not linked to account', 400);

      const now = new Date();
      const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days expiration

      const { data, error } = await supabase
        .from('availability_updates')
        .insert({
          faculty_id: fac.id,
          day_of_week: payload.day_of_week,
          period_number: payload.period_number,
          status: payload.status,
          note: payload.note || null,
          message: payload.note || null,
          is_recurring: payload.is_recurring ?? false,
          starts_at: now.toISOString(),
          expires_at: expires.toISOString(),
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 5. Create Procedure (HOD & Admin)
    if (route === '/procedures') {
      const payload = body as {
        title: string;
        category: string;
        description?: string;
        steps?: string[];
        required_documents?: string[];
        responsible_faculty_id?: string;
      };

      if (!payload.title || !payload.category) {
        throw new ApiError('Procedure title and category are required', 400);
      }

      const { data, error } = await supabase
        .from('procedures')
        .insert({
          title: payload.title.trim(),
          category: payload.category.trim(),
          description: payload.description?.trim() || null,
          steps: payload.steps || [],
          required_documents: payload.required_documents || [],
          responsible_faculty_id: payload.responsible_faculty_id || null,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 6. Upload Document (HOD & Admin)
    if (route === '/documents/upload') {
      const formData = body as FormData;
      const file = formData.get('file') as File;
      const title = String(formData.get('title') || '').trim();
      const category = String(formData.get('category') || '').trim();
      const description = String(formData.get('description') || '').trim() || null;

      if (!file) throw new ApiError('No file provided', 400);

      const storagePath = `${Date.now()}_${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
      const { error: uploadErr } = await supabase.storage.from('documents').upload(storagePath, file);
      if (uploadErr) throw new ApiError(`Storage upload failed: ${uploadErr.message}`, 400);

      const { data: doc, error: docErr } = await supabase
        .from('documents')
        .insert({
          title,
          category,
          description,
          original_filename: file.name,
          storage_path: storagePath,
          mime_type: file.type || 'application/pdf',
          file_size_bytes: file.size,
          version: 1,
          is_active: true,
        })
        .select()
        .single();

      if (docErr) throw new ApiError(docErr.message, 400);
      return doc as unknown as T;
    }

    // 7. Upload Timetable PDF (Admin)
    if (route === '/timetables/upload') {
      const formData = body as FormData;
      const file = formData.get('file') as File;
      if (!file) throw new ApiError('No timetable PDF provided', 400);

      const storagePath = `timetable_${Date.now()}_${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
      const { error: uploadErr } = await supabase.storage.from('timetables').upload(storagePath, file);
      if (uploadErr) throw new ApiError(`Storage upload failed: ${uploadErr.message}`, 400);

      const { data: upload, error } = await supabase
        .from('timetable_uploads')
        .insert({
          original_filename: file.name,
          storage_path: storagePath,
          status: 'review',
          processing_message: 'Timetable PDF uploaded. Ready for review and schedule publication.',
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return upload as unknown as T;
    }

    // 8. Publish Timetable (Admin)
    if (route.endsWith('/publish')) {
      const id = route.split('/')[2];
      const payload = body as { entries: Record<string, unknown>[] };

      // Supersede current published uploads
      await supabase.from('timetable_uploads').update({ status: 'superseded' }).eq('status', 'published');

      // Update this upload to published
      const { error: upErr } = await supabase
        .from('timetable_uploads')
        .update({ status: 'published' })
        .eq('id', id);

      if (upErr) throw new ApiError(upErr.message, 400);

      // Insert reviewed entries
      if (payload.entries && payload.entries.length > 0) {
        const rows = payload.entries.map((e) => ({
          upload_id: id,
          faculty_id: e.faculty_id,
          day_of_week: Number(e.day_of_week),
          period_number: e.period_number ? Number(e.period_number) : null,
          start_time: e.start_time,
          end_time: e.end_time,
          course_label: e.course_label || null,
          class_name: e.class_name || null,
          room_number: e.room_number || null,
        }));
        await supabase.from('timetable_entries').insert(rows);
      }

      return { id, status: 'published' } as unknown as T;
    }

    // 9. Assign Year Coordinator (HOD & Admin)
    if (route === '/hod/assign-year-coordinator') {
      const { year_scope, faculty_id } = body as { year_scope: number; faculty_id: string };
      if (!year_scope || !faculty_id) throw new ApiError('Year and faculty are required', 400);

      // Find or create responsibility for Year Coordinator
      const respName = `Year ${year_scope} Coordinator`;
      let respId: string;

      const { data: existingResp } = await supabase
        .from('responsibilities')
        .select('id')
        .eq('year_scope', year_scope)
        .eq('is_year_coordinator', true)
        .maybeSingle();

      if (existingResp) {
        respId = existingResp.id;
      } else {
        const { data: newResp, error: rErr } = await supabase
          .from('responsibilities')
          .insert({
            name: respName,
            description: `Coordinates academic operations and student support for ${year_scope}th Year CSE.`,
            year_scope,
            is_year_coordinator: true,
            is_active: true,
          })
          .select()
          .single();
        if (rErr) throw new ApiError(rErr.message, 400);
        respId = newResp.id;
      }

      // Deactivate prior assignments for this coordinator role
      await supabase
        .from('faculty_responsibilities')
        .delete()
        .eq('responsibility_id', respId);

      // Assign new faculty
      const { data: assignment, error: aErr } = await supabase
        .from('faculty_responsibilities')
        .insert({
          faculty_id,
          responsibility_id: respId,
        })
        .select()
        .single();

      if (aErr) throw new ApiError(aErr.message, 400);
      return assignment as unknown as T;
    }

    // 10. AI Assistant Chat
    if (route === '/chat') {
      const { question } = (body as { question: string }) || {};
      if (!question?.trim()) throw new ApiError('Question required', 400);

      const q = question.toLowerCase();
      const [faculty, procedures, documents, inCharges] = await Promise.all([
        supabase.from('faculty_profiles').select('full_name, designation, cabin').eq('is_active', true).limit(10),
        supabase.from('procedures').select('title, category, description').eq('is_active', true).limit(10),
        supabase.from('documents').select('id, title, category, description').eq('is_active', true).limit(10),
        supabase.from('responsibilities').select('name, description').eq('is_active', true).limit(10),
      ]);

      const sources: RecordItem[] = [];
      const contextLines: string[] = [];

      (faculty.data || []).forEach((f) => {
        if (q.includes(f.full_name.toLowerCase()) || q.includes('cabin') || q.includes('faculty') || q.includes('teacher')) {
          contextLines.push(`Faculty ${f.full_name}: Designation: ${f.designation || 'N/A'}, Cabin: ${f.cabin || 'Not recorded'}`);
          sources.push({ title: `Faculty: ${f.full_name}`, type: 'faculty' });
        }
      });

      (procedures.data || []).forEach((p) => {
        if (q.includes(p.title.toLowerCase()) || q.includes('procedure') || q.includes('certificate') || q.includes('permission') || q.includes('leave') || q.includes('hall ticket')) {
          contextLines.push(`Official Procedure "${p.title}" (${p.category}): ${p.description || 'Consult department procedures'}`);
          sources.push({ title: `Procedure: ${p.title}`, type: 'procedure' });
        }
      });

      (documents.data || []).forEach((d) => {
        if (q.includes(d.title.toLowerCase()) || q.includes('form') || q.includes('document') || q.includes('regulation') || q.includes('syllabus')) {
          contextLines.push(`Document "${d.title}" (${d.category}): ${d.description || 'Official CSE document'}`);
          sources.push({ title: d.title, type: 'document' });
        }
      });

      (inCharges.data || []).forEach((r) => {
        if (q.includes(r.name.toLowerCase()) || q.includes('coordinator') || q.includes('in charge') || q.includes('incharge')) {
          contextLines.push(`In-Charge Role "${r.name}": ${r.description || 'Assigned faculty responsibility'}`);
          sources.push({ title: r.name, type: 'responsibility' });
        }
      });

      let answer = '';
      if (contextLines.length > 0) {
        answer = `Based on verified KARE CSE department records:\n\n${contextLines.map((l) => `• ${l}`).join('\n\n')}`;
      } else {
        answer = "I couldn't find verified CSE records matching your exact question. Please consult the 'Faculty in-charges', 'Procedures', or the departmental office.";
      }

      return { answer, sources } as unknown as T;
    }

    throw new ApiError(`Endpoint POST ${path} not implemented`, 404);
  },

  async patch<T>(path: string, body: unknown): Promise<T> {
    const route = path.split('?')[0];

    // 1. Faculty updates own profile (cabin, phone, office_hours, bio)
    if (route === '/faculty/my-profile') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const payload = body as Record<string, unknown>;
      const allowed = {
        cabin: payload.cabin || null,
        phone: payload.phone || null,
        office_hours: payload.office_hours || null,
        bio: payload.bio || null,
      };

      const { data, error } = await supabase
        .from('faculty_profiles')
        .update(allowed)
        .eq('user_id', user.id)
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 2. Archive or Update Procedure (HOD & Admin)
    if (route.startsWith('/procedures/')) {
      const id = route.replace('/procedures/', '').replace('/archive', '');
      const isArchive = route.endsWith('/archive');
      const payload = isArchive ? { is_active: false } : (body as Record<string, unknown>);

      const { data, error } = await supabase
        .from('procedures')
        .update(payload)
        .eq('id', id)
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 3. Archive Document
    if (route.startsWith('/documents/') && route.endsWith('/archive')) {
      const id = route.split('/')[2];
      const { error } = await supabase.from('documents').update({ is_active: false }).eq('id', id);
      if (error) throw new ApiError(error.message, 400);
      return { id, is_active: false } as unknown as T;
    }

    // 4. Toggle User Active
    if (route.startsWith('/users/') && route.endsWith('/active')) {
      const id = route.split('/')[2];
      const params = new URLSearchParams(path.split('?')[1] || '');
      const active = params.get('active') === 'true';

      const { error } = await supabase.from('profiles').update({ is_active: active }).eq('id', id);
      if (error) throw new ApiError(error.message, 400);
      return { id, is_active: active } as unknown as T;
    }

    throw new ApiError(`Endpoint PATCH ${path} not implemented`, 404);
  },
};
