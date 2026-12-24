-- ====================================================================
-- CAMPUS CONNECT MIGRATION 11: HOD IN-CHARGES, HISTORY, & AVAILABILITY
-- File: supabase/11_hod_faculty_updates.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. RESPONSIBILITIES: ADD CUSTOM ROLES AND ROLE NAME
ALTER TABLE public.responsibilities ADD COLUMN IF NOT EXISTS is_custom_role boolean NOT NULL DEFAULT false;
ALTER TABLE public.responsibilities ADD COLUMN IF NOT EXISTS role_name text;

-- Backfill role_name from name where missing
UPDATE public.responsibilities
SET role_name = name
WHERE role_name IS NULL;

-- 2. CREATE RESPONSIBILITY HISTORY TABLE (HOD AUDIT LOG)
CREATE TABLE IF NOT EXISTS public.responsibility_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  responsibility_id uuid REFERENCES public.responsibilities(id) ON DELETE CASCADE,
  role_name text NOT NULL,
  old_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  old_faculty_name text,
  new_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  new_faculty_name text,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_responsibility_history_changed_at 
  ON public.responsibility_history(changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_responsibility_history_resp_id 
  ON public.responsibility_history(responsibility_id);

-- 3. RLS POLICIES FOR RESPONSIBILITY HISTORY
-- Visible ONLY to Department Leadership (HOD and Admin), never students or regular faculty
ALTER TABLE public.responsibility_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Management can view responsibility history" ON public.responsibility_history;
CREATE POLICY "Management can view responsibility history"
  ON public.responsibility_history FOR SELECT
  TO authenticated
  USING (public.is_management());

DROP POLICY IF EXISTS "Management can insert responsibility history" ON public.responsibility_history;
CREATE POLICY "Management can insert responsibility history"
  ON public.responsibility_history FOR INSERT
  TO authenticated
  WITH CHECK (public.is_management());

-- 4. EXPAND AVAILABILITY UPDATES STATUS CONSTRAINT TO INCLUDE 'In cabin'
ALTER TABLE public.availability_updates DROP CONSTRAINT IF EXISTS availability_updates_status_check;
ALTER TABLE public.availability_updates ADD CONSTRAINT availability_updates_status_check 
  CHECK (status IN ('available', 'busy', 'away', 'open', 'Open', 'Busy', 'In cabin', 'Not reported'));

-- 5. REALTIME PUBLICATION FOR RESPONSIBILITY HISTORY (OPTIONAL)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.responsibility_history;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
