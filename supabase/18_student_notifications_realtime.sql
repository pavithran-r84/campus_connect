-- ====================================================================
-- CAMPUS CONNECT MIGRATION 18: STUDENT REALTIME NOTIFICATIONS
-- File: supabase/18_student_notifications_realtime.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- Enable Supabase Realtime events for documents and procedures so
-- student notification bells update immediately when HOD or Admin
-- adds a new form, document, or procedure (availability_updates was
-- already added in 08_role_update.sql).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.documents;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.procedures;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
