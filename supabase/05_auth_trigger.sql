-- ====================================================================
-- CAMPUS CONNECT MIGRATION 05: AUTH USER CREATION TRIGGER
-- File: supabase/05_auth_trigger.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- NOTE:
-- In Supabase, creating a trigger on auth.users requires postgres role privileges.
-- If your specific Supabase project tier or organization settings ever refuse
-- trigger creation on the auth schema, do not worry: new users can have their profiles
-- provisioned via migration 06, or via Supabase Dashboard Database Webhooks.

-- 1. Trigger function to auto-provision a profile row for new auth signups
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_name text;
BEGIN
  -- Use display_name from metadata or fallback to the email username
  v_display_name := coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1));

  -- Security rule: Roles are NEVER self-selected during registration.
  -- Every new account defaults to 'student'. Only administrators can promote accounts.
  INSERT INTO public.profiles (id, email, role, display_name, is_active)
  VALUES (
    new.id,
    lower(new.email),
    'student',
    v_display_name,
    true
  )
  ON CONFLICT (id) DO UPDATE
  SET email = excluded.email,
      updated_at = now();

  RETURN new;
END;
$$;

-- 2. Bind trigger to auth.users table
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
