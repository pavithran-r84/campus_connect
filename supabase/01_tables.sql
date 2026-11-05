-- ====================================================================
-- CAMPUS CONNECT MIGRATION 01: TABLES, ENUMS, INDEXES
-- File: supabase/01_tables.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. PROFILES (Base user table linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('student', 'faculty', 'hod', 'admin')),
  display_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. STUDENT PROFILES
CREATE TABLE IF NOT EXISTS public.student_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id text UNIQUE,
  section text,
  year integer CHECK (year BETWEEN 1 AND 8),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. FACULTY PROFILES
CREATE TABLE IF NOT EXISTS public.faculty_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id text NOT NULL UNIQUE,
  user_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  designation text,
  email text,
  phone text,
  cabin text,
  bio text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. RESPONSIBILITIES
CREATE TABLE IF NOT EXISTS public.responsibilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. FACULTY RESPONSIBILITIES
CREATE TABLE IF NOT EXISTS public.faculty_responsibilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE CASCADE,
  responsibility_id uuid NOT NULL REFERENCES public.responsibilities(id) ON DELETE CASCADE,
  effective_from date,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. SERVICES
CREATE TABLE IF NOT EXISTS public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL,
  instructions text,
  responsible_office text,
  responsible_faculty_id uuid REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. DOCUMENTS
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL,
  description text,
  storage_path text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL DEFAULT 'application/pdf',
  file_size_bytes bigint NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  replaces_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. DOCUMENT PAGES
CREATE TABLE IF NOT EXISTS public.document_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  page_number integer NOT NULL,
  content_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. TIMETABLE UPLOADS
CREATE TABLE IF NOT EXISTS public.timetable_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_filename text NOT NULL,
  storage_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'review', 'published', 'rejected')),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  entry_count integer NOT NULL DEFAULT 0,
  processing_message text
);

-- 10. TIMETABLE ENTRIES
CREATE TABLE IF NOT EXISTS public.timetable_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id uuid NOT NULL REFERENCES public.timetable_uploads(id) ON DELETE CASCADE,
  faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE CASCADE,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  course_label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 11. AVAILABILITY UPDATES
CREATE TABLE IF NOT EXISTS public.availability_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('available', 'busy', 'away')),
  message text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 12. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_faculty_profiles_faculty_id ON public.faculty_profiles(faculty_id);
CREATE INDEX IF NOT EXISTS idx_faculty_profiles_is_active ON public.faculty_profiles(is_active);
CREATE INDEX IF NOT EXISTS idx_responsibilities_is_active ON public.responsibilities(is_active);
CREATE INDEX IF NOT EXISTS idx_services_is_active ON public.services(is_active);
CREATE INDEX IF NOT EXISTS idx_documents_is_active ON public.documents(is_active);
CREATE INDEX IF NOT EXISTS idx_documents_category ON public.documents(category);
CREATE INDEX IF NOT EXISTS idx_document_pages_document_id ON public.document_pages(document_id);
CREATE INDEX IF NOT EXISTS idx_timetable_uploads_status ON public.timetable_uploads(status);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_upload ON public.timetable_entries(upload_id);
CREATE INDEX IF NOT EXISTS idx_timetable_entries_faculty ON public.timetable_entries(faculty_id);
CREATE INDEX IF NOT EXISTS idx_availability_faculty ON public.availability_updates(faculty_id);
CREATE INDEX IF NOT EXISTS idx_availability_expires ON public.availability_updates(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON public.audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at);
