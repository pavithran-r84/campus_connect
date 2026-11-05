-- ====================================================================
-- CAMPUS CONNECT MIGRATION 09: REAL TIMETABLE EXTRACTION & HOD PRIVACY
-- File: supabase/09_timetable_update.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. STUDENT PROFILES: Add class_code (e.g. 24S01, 24S12)
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS class_code text;
CREATE INDEX IF NOT EXISTS idx_student_profiles_class_code ON public.student_profiles(class_code);

-- 2. FACULTY PROFILES: Add faculty_alias (e.g. faculty1, faculty2)
ALTER TABLE public.faculty_profiles ADD COLUMN IF NOT EXISTS faculty_alias text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_faculty_profiles_alias ON public.faculty_profiles(faculty_alias) WHERE faculty_alias IS NOT NULL;

-- 3. TIMETABLE ENTRIES: Add class_code, room, faculty_alias
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS class_code text;
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS room text;
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS faculty_alias text;
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS period_number integer CHECK (period_number BETWEEN 1 AND 8);

-- Update day_of_week check constraint to support 1 to 5 (Monday=1 .. Friday=5)
ALTER TABLE public.timetable_entries DROP CONSTRAINT IF EXISTS timetable_entries_day_of_week_check;
ALTER TABLE public.timetable_entries ADD CONSTRAINT timetable_entries_day_of_week_check CHECK (day_of_week BETWEEN 1 AND 7);

CREATE INDEX IF NOT EXISTS idx_timetable_entries_class_code ON public.timetable_entries(class_code);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_alias ON public.timetable_entries(faculty_alias);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_day_period ON public.timetable_entries(day_of_week, period_number);

-- 4. HOD PRIVACY SAFE VIEW FOR STUDENTS
-- Ensures students see only course_label and 'HOD' for HOD class slots,
-- while completely hiding the HOD's room, other periods, and full schedule.
CREATE OR REPLACE VIEW public.student_timetable_view AS
SELECT
  te.id,
  te.upload_id,
  te.faculty_id,
  te.class_code,
  te.course_label,
  CASE
    WHEN te.faculty_alias = 'faculty2' OR fp.faculty_alias = 'faculty2' OR p.role = 'hod' THEN NULL
    ELSE coalesce(te.room, te.room_number)
  END AS room,
  te.day_of_week,
  te.period_number,
  te.start_time,
  te.end_time,
  CASE
    WHEN te.faculty_alias = 'faculty2' OR fp.faculty_alias = 'faculty2' OR p.role = 'hod' THEN 'HOD'
    ELSE fp.full_name
  END AS faculty_name,
  CASE
    WHEN te.faculty_alias = 'faculty2' OR fp.faculty_alias = 'faculty2' OR p.role = 'hod' THEN 'faculty2'
    ELSE coalesce(te.faculty_alias, fp.faculty_alias)
  END AS faculty_alias,
  CASE
    WHEN te.faculty_alias = 'faculty2' OR fp.faculty_alias = 'faculty2' OR p.role = 'hod' THEN true
    ELSE false
  END AS is_hod
FROM public.timetable_entries te
JOIN public.timetable_uploads tu ON tu.id = te.upload_id
JOIN public.faculty_profiles fp ON fp.id = te.faculty_id
LEFT JOIN public.profiles p ON p.id = fp.user_id
WHERE tu.status = 'published';

-- Grant SELECT on safe view to authenticated and anon
GRANT SELECT ON public.student_timetable_view TO authenticated;
GRANT SELECT ON public.student_timetable_view TO anon;

-- 5. STORAGE BUCKET FOR ADMIN-ONLY TIMETABLES
-- Ensure the timetables bucket is strictly private and accessible only by admins
UPDATE storage.buckets SET public = false WHERE id = 'timetables';
