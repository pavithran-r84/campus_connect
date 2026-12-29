-- ====================================================================
-- CAMPUS CONNECT MIGRATION 21: ADMIN SELECT POLICY ON PROFILES
-- File: supabase/21_admin_profiles_select_rls.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- Allow administrators to SELECT any profile row (active or inactive).
-- Fixes PostgreSQL RLS error during admin deactivation/activation:
--   "new row violates row-level security policy for table \"profiles\""
-- which occurred when UPDATE ... RETURNING (or GET /users) evaluated
-- SELECT policies against a profile row with is_active = false.
-- Uses SECURITY DEFINER helper public.is_admin() to avoid RLS recursion.
DROP POLICY IF EXISTS "Admins can view any profile" ON public.profiles;
CREATE POLICY "Admins can view any profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (public.is_admin());
