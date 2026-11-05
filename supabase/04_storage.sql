-- ====================================================================
-- CAMPUS CONNECT MIGRATION 04: STORAGE BUCKETS & POLICIES
-- File: supabase/04_storage.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- Isolated in its own file so a storage permission snag cannot block other migrations
-- ====================================================================

-- 1. Create storage buckets if they do not already exist
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('documents', 'documents', false),
  ('timetables', 'timetables', false)
ON CONFLICT (id) DO NOTHING;

-- 2. Storage Policies for 'documents' bucket
DROP POLICY IF EXISTS "Authenticated users can read documents" ON storage.objects;
CREATE POLICY "Authenticated users can read documents"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'documents');

DROP POLICY IF EXISTS "Admins can upload documents" ON storage.objects;
CREATE POLICY "Admins can upload documents"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'documents' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete documents" ON storage.objects;
CREATE POLICY "Admins can delete documents"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'documents' AND public.is_admin());

-- 3. Storage Policies for 'timetables' bucket
DROP POLICY IF EXISTS "Management can read timetables" ON storage.objects;
CREATE POLICY "Management can read timetables"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'timetables' AND public.is_management());

DROP POLICY IF EXISTS "Admins can upload timetables" ON storage.objects;
CREATE POLICY "Admins can upload timetables"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'timetables' AND public.is_admin());
