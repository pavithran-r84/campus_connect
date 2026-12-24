-- ====================================================================
-- CAMPUS CONNECT MIGRATION 13: CLEANUP STALE AVAILABILITY ROWS
-- File: supabase/13_cleanup_old_availability.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- Delete stale 0-based / out-of-range day_of_week rows from before the
-- Mon-Fri (1..5) schedule standardization. Rows with day_of_week IS NULL
-- (such as HOD cabin status updates) are intentionally preserved.
DELETE FROM public.availability_updates
WHERE day_of_week IS NOT NULL
  AND day_of_week NOT IN (1, 2, 3, 4, 5);
