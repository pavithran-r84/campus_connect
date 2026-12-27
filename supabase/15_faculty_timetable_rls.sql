-- ====================================================================
-- CAMPUS CONNECT MIGRATION 15: FACULTY ACCESS TO PUBLISHED TIMETABLES
-- File: supabase/15_faculty_timetable_rls.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. SECURITY DEFINER helper so RLS on timetable_entries never gets
-- blocked by nested RLS evaluation on timetable_uploads.
CREATE OR REPLACE FUNCTION public.is_published_timetable_upload(target_upload_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.timetable_uploads u
    WHERE u.id = target_upload_id
      AND u.status = 'published'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_published_timetable_upload(uuid) TO authenticated;

-- 2. Allow authenticated users (including faculty) to read published
-- timetable_uploads metadata so /faculty/my-schedule can locate the
-- active published upload_id. Pending/review/rejected uploads remain
-- restricted to management (HOD & Admin).
DROP POLICY IF EXISTS "Authenticated users can view published timetable uploads" ON public.timetable_uploads;
CREATE POLICY "Authenticated users can view published timetable uploads"
  ON public.timetable_uploads FOR SELECT
  TO authenticated
  USING (status = 'published' OR public.is_management());

-- 3. Update timetable_entries SELECT policy to use the SECURITY DEFINER helper.
DROP POLICY IF EXISTS "Users can view published timetable entries" ON public.timetable_entries;
CREATE POLICY "Users can view published timetable entries"
  ON public.timetable_entries FOR SELECT
  TO authenticated
  USING (
    public.is_published_timetable_upload(upload_id)
    OR public.is_management()
  );
