-- ====================================================================
-- CAMPUS CONNECT MIGRATION 08: ROLE LAYOUT UPDATES
-- File: supabase/08_role_update.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. PROCEDURES TABLE
CREATE TABLE IF NOT EXISTS public.procedures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL,
  description text,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  required_documents text[] NOT NULL DEFAULT '{}',
  responsible_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_procedures_is_active ON public.procedures(is_active);
CREATE INDEX IF NOT EXISTS idx_procedures_category ON public.procedures(category);

-- 2. TIMETABLE ENTRIES ENHANCEMENTS
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS class_name text;
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS room_number text;
ALTER TABLE public.timetable_entries ADD COLUMN IF NOT EXISTS period_number integer CHECK (period_number BETWEEN 1 AND 8);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_class ON public.timetable_entries(class_name);

-- 3. RESPONSIBILITIES ENHANCEMENTS (YEAR COORDINATORS)
ALTER TABLE public.responsibilities ADD COLUMN IF NOT EXISTS year_scope integer CHECK (year_scope BETWEEN 1 AND 4);
ALTER TABLE public.responsibilities ADD COLUMN IF NOT EXISTS is_year_coordinator boolean NOT NULL DEFAULT false;

-- Enforce exactly one active coordinator per academic year (1-4)
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_year_coordinator 
  ON public.responsibilities (year_scope) 
  WHERE is_year_coordinator = true AND is_active = true AND year_scope IS NOT NULL;

-- 4. FACULTY PROFILES ENHANCEMENTS
ALTER TABLE public.faculty_profiles ADD COLUMN IF NOT EXISTS office_hours text;

-- 5. STUDENT PROFILES ENHANCEMENTS (NOTIFICATION TRACKING)
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS last_seen_notifications_at timestamptz DEFAULT now();

-- 6. AVAILABILITY UPDATES ENHANCEMENTS
ALTER TABLE public.availability_updates DROP CONSTRAINT IF EXISTS availability_updates_status_check;
ALTER TABLE public.availability_updates ADD CONSTRAINT availability_updates_status_check 
  CHECK (status IN ('available', 'busy', 'away', 'open', 'Open', 'Busy', 'Not reported'));

ALTER TABLE public.availability_updates ADD COLUMN IF NOT EXISTS day_of_week integer;
ALTER TABLE public.availability_updates ADD COLUMN IF NOT EXISTS period_number integer;
ALTER TABLE public.availability_updates ADD COLUMN IF NOT EXISTS specific_date date;
ALTER TABLE public.availability_updates ADD COLUMN IF NOT EXISTS is_recurring boolean DEFAULT false;
ALTER TABLE public.availability_updates ADD COLUMN IF NOT EXISTS note text;

-- 7. RLS FOR PROCEDURES
ALTER TABLE public.procedures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone authenticated can view active procedures" ON public.procedures;
DROP POLICY IF EXISTS "Management can manage procedures" ON public.procedures;

CREATE POLICY "Anyone authenticated can view active procedures"
  ON public.procedures FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_management());

CREATE POLICY "Management can manage procedures"
  ON public.procedures FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- 8. EXPAND MANAGEMENT POLICIES FOR DOCUMENTS (HOD + Admin)
DROP POLICY IF EXISTS "Admins can manage documents" ON public.documents;
DROP POLICY IF EXISTS "Management can manage documents" ON public.documents;

CREATE POLICY "Management can manage documents"
  ON public.documents FOR ALL
  TO authenticated
  USING (public.is_management())
  WITH CHECK (public.is_management());

-- 9. ALLOW STUDENTS TO UPDATE THEIR OWN LAST SEEN NOTIFICATIONS
DROP POLICY IF EXISTS "Students can update their own last_seen_notifications_at" ON public.student_profiles;

CREATE POLICY "Students can update their own last_seen_notifications_at"
  ON public.student_profiles FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 10. REALTIME PUBLICATION FOR AVAILABILITY UPDATES
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.availability_updates;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
