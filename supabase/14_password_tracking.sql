-- ====================================================================
-- CAMPUS CONNECT MIGRATION 14: SELF-SERVICE PASSWORD TRACKING
-- File: supabase/14_password_tracking.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- Track when a user last changed their own password via Profile -> Change password.
-- NULL means the current password was set/reset by an administrator ("Password set by admin").
-- Non-null means the user changed it themselves ("Changed by user on <date>").
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_password_changed_at timestamptz;
