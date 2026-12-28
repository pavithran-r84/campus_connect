-- ====================================================================
-- CAMPUS CONNECT MIGRATION 20: STUDENT CLASS STRENGTH RPC
-- File: supabase/20_student_class_count_rpc.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- Returns only the integer count of active enrolled students sharing
-- the authenticated student's class_code (e.g. 24S01), without exposing
-- any classmate personal details under student_profiles RLS.
CREATE OR REPLACE FUNCTION public.get_my_class_student_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT count(*)::integer
    FROM public.student_profiles sp
    JOIN public.student_profiles me ON me.user_id = auth.uid()
    LEFT JOIN public.profiles p ON p.id = sp.user_id
    WHERE coalesce(p.is_active, true) = true
      AND upper(trim(coalesce(me.class_code, me.section, ''))) <> ''
      AND upper(trim(coalesce(sp.class_code, sp.section, ''))) = upper(trim(coalesce(me.class_code, me.section, '')))
  ), 0);
$$;

GRANT EXECUTE ON FUNCTION public.get_my_class_student_count() TO authenticated;
