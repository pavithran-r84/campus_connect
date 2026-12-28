-- ====================================================================
-- CAMPUS CONNECT MIGRATION 17: CLASS COORDINATORS & STUDENT DETAILS
-- File: supabase/17_class_coordinators_and_student_details.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. ADD STUDENT PERSONAL & FAMILY CONTACT COLUMNS TO student_profiles
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS parent_name text;
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS parent_phone text;
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS address text;

-- 2. CLASS COORDINATORS TABLE (1 SECTION -> 1 FACULTY, MAX 2 SECTIONS PER FACULTY)
CREATE TABLE IF NOT EXISTS public.class_coordinators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_code text NOT NULL UNIQUE,
  faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_class_coordinators_faculty_id
  ON public.class_coordinators(faculty_id);

CREATE OR REPLACE FUNCTION public.enforce_max_two_coordinated_sections()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  NEW.class_code := upper(trim(NEW.class_code));
  IF NEW.class_code IS NULL OR NEW.class_code = '' THEN
    RAISE EXCEPTION 'class_code is required for a class coordinator assignment.';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.class_coordinators
  WHERE faculty_id = NEW.faculty_id
    AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'A faculty member can coordinate at most 2 sections.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_max_two_coordinated_sections ON public.class_coordinators;
CREATE TRIGGER trg_enforce_max_two_coordinated_sections
  BEFORE INSERT OR UPDATE ON public.class_coordinators
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_max_two_coordinated_sections();

-- 3. CLASS COORDINATOR REASSIGNMENT HISTORY (HOD & ADMIN AUDIT TRAIL)
CREATE TABLE IF NOT EXISTS public.class_coordinator_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_code text NOT NULL,
  old_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  old_faculty_name text,
  new_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  new_faculty_name text,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_class_coordinator_history_changed_at
  ON public.class_coordinator_history(changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_class_coordinator_history_class_code
  ON public.class_coordinator_history(class_code);

-- 4. HELPER FUNCTION TO CHECK IF CALLER IS CLASS COORDINATOR FOR A SECTION
CREATE OR REPLACE FUNCTION public.is_class_coordinator_for(p_class_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_coordinators cc
    JOIN public.faculty_profiles fp ON fp.id = cc.faculty_id
    WHERE upper(cc.class_code) = upper(trim(coalesce(p_class_code, '')))
      AND fp.is_active = true
      AND (
        fp.user_id = auth.uid()
        OR lower(coalesce(fp.email, '')) = lower(coalesce((SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()), ''))
      )
  );
$$;

-- 5. PROTECT ACADEMIC / IDENTITY COLUMNS ON student_profiles FROM NON-ADMIN UPDATES
CREATE OR REPLACE FUNCTION public.protect_student_academic_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.register_number IS DISTINCT FROM OLD.register_number
       OR NEW.class_code IS DISTINCT FROM OLD.class_code
       OR NEW.section IS DISTINCT FROM OLD.section
       OR NEW.year IS DISTINCT FROM OLD.year THEN
      RAISE EXCEPTION 'Only administrators can modify register number, user link, or class code.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_student_academic_columns ON public.student_profiles;
CREATE TRIGGER trg_protect_student_academic_columns
  BEFORE UPDATE ON public.student_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_student_academic_columns();

-- 6. RLS POLICIES FOR class_coordinators
ALTER TABLE public.class_coordinators ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view class coordinators" ON public.class_coordinators;
CREATE POLICY "Authenticated users can view class coordinators"
  ON public.class_coordinators FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Management can manage class coordinators" ON public.class_coordinators;
CREATE POLICY "Management can manage class coordinators"
  ON public.class_coordinators FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- 7. RLS POLICIES FOR class_coordinator_history (HOD & ADMIN ONLY)
ALTER TABLE public.class_coordinator_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management can view class coordinator history" ON public.class_coordinator_history;
CREATE POLICY "Management can view class coordinator history"
  ON public.class_coordinator_history FOR SELECT
  TO authenticated
  USING (public.is_management());

DROP POLICY IF EXISTS "Management can insert class coordinator history" ON public.class_coordinator_history;
CREATE POLICY "Management can insert class coordinator history"
  ON public.class_coordinator_history FOR INSERT
  TO authenticated
  WITH CHECK (public.is_management());

-- 8. RLS POLICY ALLOWING CLASS COORDINATORS TO UPDATE THEIR SECTION STUDENTS
DROP POLICY IF EXISTS "Class coordinators can update their section students" ON public.student_profiles;
CREATE POLICY "Class coordinators can update their section students"
  ON public.student_profiles FOR UPDATE
  TO authenticated
  USING (public.is_faculty() AND public.is_class_coordinator_for(coalesce(class_code, section)))
  WITH CHECK (public.is_faculty() AND public.is_class_coordinator_for(coalesce(class_code, section)));
