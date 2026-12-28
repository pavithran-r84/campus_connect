-- ====================================================================
-- CAMPUS CONNECT MIGRATION 19: NOTIFICATION DISMISSALS & HOD NAME
-- File: supabase/19_notification_dismissals_and_hod_name.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. PER-STUDENT NOTIFICATION DISMISSAL LIST
-- Students already have RLS UPDATE permission on their own student_profiles row,
-- and trigger trg_protect_student_academic_columns only guards academic identity columns.
ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS dismissed_notifications text[] NOT NULL DEFAULT '{}';

-- 2. UPDATE student_timetable_view TO DISPLAY HOD'S NAME INSTEAD OF 'HOD'
-- Preserves HOD schedule & room privacy (room remains NULL, is_hod remains true,
-- and free periods remain hidden from students).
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
  coalesce(nullif(trim(fp.full_name), ''), 'Head of Department') AS faculty_name,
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

GRANT SELECT ON public.student_timetable_view TO authenticated;
GRANT SELECT ON public.student_timetable_view TO anon;
