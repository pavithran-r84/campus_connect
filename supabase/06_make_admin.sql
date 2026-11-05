-- ====================================================================
-- CAMPUS CONNECT MIGRATION 06: PROMOTE USER TO ADMINISTRATOR
-- File: supabase/06_make_admin.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- INSTRUCTIONS:
-- 1. First ensure the user account exists in Supabase:
--    Go to Supabase Dashboard -> Authentication -> Users -> Add user -> Create user
--    Email: admin@kare.ac.in (or your desired email)
--    Password: your password
--    Auto Confirm User: CHECKED / YES
-- 2. Run the statement below to promote that account to 'admin':

INSERT INTO public.profiles (id, email, display_name, role, is_active)
SELECT 
  id, 
  lower(email), 
  'Campus Administrator', 
  'admin', 
  true
FROM auth.users
WHERE lower(email) = lower('admin@kare.ac.in')
ON CONFLICT (id) DO UPDATE
SET role = 'admin',
    is_active = true,
    display_name = 'Campus Administrator',
    updated_at = now();
