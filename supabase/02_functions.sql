-- ====================================================================
-- CAMPUS CONNECT MIGRATION 02: HELPER FUNCTIONS
-- File: supabase/02_functions.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. Primary role resolver function
-- SECURITY DEFINER with explicit search_path = public
-- Reads the caller's role from public.profiles without triggering RLS recursion
CREATE OR REPLACE FUNCTION public.current_role_name()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  RETURN v_role;
END;
$$;

-- 2. Check if user is an administrator
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() = 'admin', false);
$$;

-- 3. Check if user has departmental management rights (admin or hod)
CREATE OR REPLACE FUNCTION public.is_management()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() IN ('admin', 'hod'), false);
$$;

-- 4. Check if user is faculty
CREATE OR REPLACE FUNCTION public.is_faculty()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() = 'faculty', false);
$$;
