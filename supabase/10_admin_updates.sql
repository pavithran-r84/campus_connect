-- ====================================================================
-- CAMPUS CONNECT MIGRATION 10: ADMIN UPDATES & REGISTER NUMBER
-- File: supabase/10_admin_updates.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. ADD register_number TO student_profiles
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS register_number text;

-- Create unique index on register_number
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_profiles_reg_no_unique 
  ON public.student_profiles(register_number) 
  WHERE register_number IS NOT NULL;

-- 2. BACKFILL register_number FROM student_id WHERE MISSING
UPDATE public.student_profiles
SET register_number = student_id
WHERE register_number IS NULL AND student_id IS NOT NULL;

-- 3. ALLOW user_id TO BE NULLABLE FOR BULK IMPORTED / PRE-STAGED STUDENTS
ALTER TABLE public.student_profiles ALTER COLUMN user_id DROP NOT NULL;

-- 4. ENSURE RLS POLICIES FOR ADMINS ON STUDENT PROFILES
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'student_profiles' AND policyname = 'Admins can manage student profiles'
  ) THEN
    CREATE POLICY "Admins can manage student profiles"
      ON public.student_profiles FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;
END $$;
