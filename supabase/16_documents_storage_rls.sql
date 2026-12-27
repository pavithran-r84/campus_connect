-- ====================================================================
-- CAMPUS CONNECT MIGRATION 16: DOCUMENTS STORAGE RLS FOR HOD & ADMIN
-- File: supabase/16_documents_storage_rls.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. Ensure private 'documents' bucket exists
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', false)
ON CONFLICT (id) DO NOTHING;

-- 2. Ensure all authenticated users (students, faculty, HOD, admin)
-- can read/download files in the 'documents' bucket
DROP POLICY IF EXISTS "Authenticated users can read documents" ON storage.objects;
CREATE POLICY "Authenticated users can read documents"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'documents');

-- 3. Allow both Admin and HOD (public.is_management()) to upload,
-- update, and delete files in the 'documents' bucket — matching the
-- public.documents table policy from 08_role_update.sql.
DROP POLICY IF EXISTS "Admins can upload documents" ON storage.objects;
DROP POLICY IF EXISTS "Management can upload documents" ON storage.objects;
CREATE POLICY "Management can upload documents"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'documents' AND public.is_management());

DROP POLICY IF EXISTS "Management can update documents" ON storage.objects;
CREATE POLICY "Management can update documents"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'documents' AND public.is_management())
  WITH CHECK (bucket_id = 'documents' AND public.is_management());

DROP POLICY IF EXISTS "Admins can delete documents" ON storage.objects;
DROP POLICY IF EXISTS "Management can delete documents" ON storage.objects;
CREATE POLICY "Management can delete documents"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'documents' AND public.is_management());
