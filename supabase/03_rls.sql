-- ====================================================================
-- CAMPUS CONNECT MIGRATION 03: ROW LEVEL SECURITY (RLS) POLICIES
-- File: supabase/03_rls.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. Enable RLS on all public tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.responsibilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_responsibilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ====================================================================
-- 2. POLICIES ON public.profiles
-- CRITICAL: No policy on profiles queries profiles directly.
-- Self-select uses id = auth.uid() directly with zero function calls.
-- ====================================================================

DROP POLICY IF EXISTS "Authenticated users can read all active profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own display name only" ON public.profiles;
DROP POLICY IF EXISTS "Admins have full access to profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can select their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can view active profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins can view any profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own display name" ON public.profiles;
DROP POLICY IF EXISTS "Admins can insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins can delete profiles" ON public.profiles;

-- 2a. Every authenticated user can SELECT their own profile row
CREATE POLICY "Users can select their own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid());

-- 2b. Authenticated users can view active profiles (for directory)
CREATE POLICY "Authenticated users can view active profiles"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (is_active = true);

-- 2c. Admins can view any profile (including inactive accounts & UPDATE RETURNING)
CREATE POLICY "Admins can view any profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- 2d. Users can update their own display name
CREATE POLICY "Users can update their own display name"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 2e. Admins can insert, update, or delete profiles
CREATE POLICY "Admins can insert profiles"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update any profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete profiles"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ====================================================================
-- 3. POLICIES ON public.student_profiles
-- ====================================================================

DROP POLICY IF EXISTS "Students can view their own profile; faculty/admins can view all" ON public.student_profiles;
DROP POLICY IF EXISTS "Admins can manage student profiles" ON public.student_profiles;

CREATE POLICY "Students can view their own profile; faculty/admins can view all"
  ON public.student_profiles FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_management() OR public.is_faculty());

CREATE POLICY "Admins can manage student profiles"
  ON public.student_profiles FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 4. POLICIES ON public.faculty_profiles
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can view active faculty profiles" ON public.faculty_profiles;
DROP POLICY IF EXISTS "Faculty can update their own cabin, phone, bio" ON public.faculty_profiles;
DROP POLICY IF EXISTS "Admins can manage faculty profiles" ON public.faculty_profiles;

CREATE POLICY "Anyone authenticated can view active faculty profiles"
  ON public.faculty_profiles FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_management());

CREATE POLICY "Faculty can update their own cabin, phone, bio"
  ON public.faculty_profiles FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins can manage faculty profiles"
  ON public.faculty_profiles FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 5. POLICIES ON public.responsibilities
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can view active responsibilities" ON public.responsibilities;
DROP POLICY IF EXISTS "Management can manage responsibilities" ON public.responsibilities;

CREATE POLICY "Anyone authenticated can view active responsibilities"
  ON public.responsibilities FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_management());

CREATE POLICY "Management can manage responsibilities"
  ON public.responsibilities FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- ====================================================================
-- 6. POLICIES ON public.faculty_responsibilities
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can view faculty assignments" ON public.faculty_responsibilities;
DROP POLICY IF EXISTS "Management can manage faculty assignments" ON public.faculty_responsibilities;

CREATE POLICY "Anyone authenticated can view faculty assignments"
  ON public.faculty_responsibilities FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Management can manage faculty assignments"
  ON public.faculty_responsibilities FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- ====================================================================
-- 7. POLICIES ON public.services
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can view active services" ON public.services;
DROP POLICY IF EXISTS "Admins can manage services" ON public.services;

CREATE POLICY "Anyone authenticated can view active services"
  ON public.services FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_management());

CREATE POLICY "Admins can manage services"
  ON public.services FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 8. POLICIES ON public.documents
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can view active documents" ON public.documents;
DROP POLICY IF EXISTS "Admins can manage documents" ON public.documents;

CREATE POLICY "Anyone authenticated can view active documents"
  ON public.documents FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_admin());

CREATE POLICY "Admins can manage documents"
  ON public.documents FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 9. POLICIES ON public.document_pages
-- ====================================================================

DROP POLICY IF EXISTS "Anyone authenticated can read document pages" ON public.document_pages;
DROP POLICY IF EXISTS "Admins can manage document pages" ON public.document_pages;

CREATE POLICY "Anyone authenticated can read document pages"
  ON public.document_pages FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_pages.document_id
      AND (d.is_active = true OR public.is_admin())
  ));

CREATE POLICY "Admins can manage document pages"
  ON public.document_pages FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 10. POLICIES ON public.timetable_uploads
-- ====================================================================

DROP POLICY IF EXISTS "Management can view all timetable uploads" ON public.timetable_uploads;
DROP POLICY IF EXISTS "Admins can manage timetable uploads" ON public.timetable_uploads;

CREATE POLICY "Management can view all timetable uploads"
  ON public.timetable_uploads FOR SELECT
  TO authenticated
  USING (public.is_management());

CREATE POLICY "Admins can manage timetable uploads"
  ON public.timetable_uploads FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 11. POLICIES ON public.timetable_entries
-- ====================================================================

DROP POLICY IF EXISTS "Users can view published timetable entries" ON public.timetable_entries;
DROP POLICY IF EXISTS "Admins can manage timetable entries" ON public.timetable_entries;

CREATE POLICY "Users can view published timetable entries"
  ON public.timetable_entries FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.timetable_uploads u
      WHERE u.id = timetable_entries.upload_id AND u.status = 'published'
    )
    OR public.is_management()
  );

CREATE POLICY "Admins can manage timetable entries"
  ON public.timetable_entries FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ====================================================================
-- 12. POLICIES ON public.availability_updates
-- ====================================================================

DROP POLICY IF EXISTS "Users can view active availability updates" ON public.availability_updates;
DROP POLICY IF EXISTS "Faculty can report their own availability" ON public.availability_updates;
DROP POLICY IF EXISTS "Management can manage all availability updates" ON public.availability_updates;

CREATE POLICY "Users can view active availability updates"
  ON public.availability_updates FOR SELECT
  TO authenticated
  USING (expires_at > now() OR public.is_management());

CREATE POLICY "Faculty can report their own availability"
  ON public.availability_updates FOR INSERT
  TO authenticated
  WITH CHECK (
    (EXISTS (
      SELECT 1 FROM public.faculty_profiles f
      WHERE f.id = availability_updates.faculty_id AND f.user_id = auth.uid()
    ) AND public.is_faculty())
    OR public.is_management()
  );

CREATE POLICY "Management can manage all availability updates"
  ON public.availability_updates FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- ====================================================================
-- 13. POLICIES ON public.audit_logs
-- ====================================================================

DROP POLICY IF EXISTS "Admins can view audit logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Authenticated users can insert audit records" ON public.audit_logs;

CREATE POLICY "Admins can view audit logs"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Authenticated users can insert audit records"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);
