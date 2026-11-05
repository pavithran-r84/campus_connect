-- ====================================================================
-- CAMPUS CONNECT: RLS FIX (SAFE & CLEAN)
-- File: supabase/migrations/20261103_fix_rls_and_auth_recursion.sql
-- Run in: Supabase SQL Editor
-- ====================================================================

-- 1. SECURITY DEFINER Helper function
-- Reads role from public.profiles without triggering policy recursion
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

-- 2. Update role check functions
CREATE OR REPLACE FUNCTION public.get_current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_role_name();
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_management()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() IN ('admin', 'hod'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_faculty()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.current_role_name() = 'faculty', false);
$$;

-- 3. Drop existing recursive policies on public.profiles
DROP POLICY IF EXISTS "Authenticated users can read all active profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own display name only" ON public.profiles;
DROP POLICY IF EXISTS "Admins have full access to profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can select their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can view active profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own display name" ON public.profiles;
DROP POLICY IF EXISTS "Admins can insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins can delete profiles" ON public.profiles;

-- 4. Create simple, non-recursive policies on public.profiles
-- Every authenticated user can directly read their own profile row (zero function calls)
CREATE POLICY "Users can select their own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid());

-- Authenticated users can view active public profiles
CREATE POLICY "Authenticated users can view active profiles"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Users can update their own display name
CREATE POLICY "Users can update their own display name"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Admins can insert, update, and delete profiles
CREATE POLICY "Admins can insert profiles"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.current_role_name() = 'admin');

CREATE POLICY "Admins can update any profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.current_role_name() = 'admin')
  WITH CHECK (public.current_role_name() = 'admin');

CREATE POLICY "Admins can delete profiles"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.current_role_name() = 'admin');
