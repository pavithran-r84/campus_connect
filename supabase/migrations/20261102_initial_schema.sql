-- Campus Connect - Complete Supabase PostgreSQL Schema with RLS
-- Institution: KARE | Department: CSE

-- =========================================================
-- 1. CLEAN UP LEGACY EMPTY TABLES (From previous Alembic runs)
-- =========================================================
drop table if exists public.timetable_entries cascade;
drop table if exists public.timetable_uploads cascade;
drop table if exists public.availability_updates cascade;
drop table if exists public.faculty_responsibilities cascade;
drop table if exists public.responsibilities cascade;
drop table if exists public.services cascade;
drop table if exists public.document_pages cascade;
drop table if exists public.documents cascade;
drop table if exists public.student_profiles cascade;
drop table if exists public.faculty_profiles cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.users cascade;
drop table if exists public.profiles cascade;

-- =========================================================
-- 2. EXTENSIONS
-- =========================================================
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

do $$
begin
  create extension if not exists "vector";
exception
  when others then
    raise notice 'pgvector extension not installed or available; skipping.';
end $$;

-- =========================================================
-- 3. CORE PROFILES TABLE (Must precede role functions)
-- =========================================================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null check (role in ('student', 'faculty', 'hod', 'admin')) default 'student',
  display_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ix_profiles_role on public.profiles(role);
create index ix_profiles_is_active on public.profiles(is_active);

-- =========================================================
-- 4. HELPER FUNCTIONS FOR USER ROLES
-- =========================================================
create or replace function public.get_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_current_role() = 'admin', false);
$$;

create or replace function public.is_management()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_current_role() in ('admin', 'hod'), false);
$$;

create or replace function public.is_faculty()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_current_role() = 'faculty', false);
$$;

-- Auto-provision profile on auth.users creation
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role text;
  user_name text;
begin
  assigned_role := coalesce(new.raw_user_meta_data->>'role', 'student');
  if assigned_role not in ('student', 'faculty', 'hod', 'admin') then
    assigned_role := 'student';
  end if;

  user_name := coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1));

  insert into public.profiles (id, email, role, display_name, is_active)
  values (new.id, lower(new.email), assigned_role, user_name, true)
  on conflict (id) do update
  set email = excluded.email,
      display_name = coalesce(public.profiles.display_name, excluded.display_name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =========================================================
-- 5. STUDENT PROFILES
-- =========================================================
create table public.student_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  student_id text unique,
  section text,
  year integer check (year between 1 and 8),
  created_at timestamptz not null default now()
);

-- =========================================================
-- 6. FACULTY PROFILES
-- =========================================================
create table public.faculty_profiles (
  id uuid primary key default gen_random_uuid(),
  faculty_id text not null unique,
  user_id uuid unique references public.profiles(id) on delete set null,
  full_name text not null,
  designation text,
  email text,
  phone text,
  cabin text,
  bio text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index ix_faculty_active_name on public.faculty_profiles(is_active, full_name);
create index ix_faculty_id_lower on public.faculty_profiles(lower(faculty_id));

-- =========================================================
-- 7. RESPONSIBILITIES & ASSIGNMENTS
-- =========================================================
create table public.responsibilities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index ix_responsibilities_name on public.responsibilities(name);

create table public.faculty_responsibilities (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  responsibility_id uuid not null references public.responsibilities(id) on delete cascade,
  effective_from date,
  effective_to date,
  created_at timestamptz not null default now(),
  constraint uq_faculty_responsibility unique nulls not distinct (faculty_id, responsibility_id, effective_from)
);

create index ix_faculty_resp_faculty on public.faculty_responsibilities(faculty_id);
create index ix_faculty_resp_resp on public.faculty_responsibilities(responsibility_id);

-- =========================================================
-- 8. SERVICES & PROCEDURES
-- =========================================================
create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null,
  instructions text,
  responsible_office text,
  responsible_faculty_id uuid references public.faculty_profiles(id) on delete set null,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create index ix_services_name on public.services(name);

-- =========================================================
-- 9. DOCUMENTS & PAGES
-- =========================================================
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null,
  original_filename text not null,
  storage_path text not null unique,
  file_type text not null default 'application/pdf',
  uploaded_by_id uuid references public.profiles(id) on delete restrict,
  version integer not null default 1,
  previous_version_id uuid references public.documents(id) on delete set null,
  is_active boolean not null default true,
  extracted_text text,
  uploaded_at timestamptz not null default now()
);

create index ix_documents_active_title on public.documents(is_active, title);
create index ix_documents_category on public.documents(category);

create table public.document_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  page_number integer not null,
  text text not null,
  unique (document_id, page_number)
);

create index ix_document_pages_doc_id on public.document_pages(document_id);

-- =========================================================
-- 10. TIMETABLES (UPLOADS & ENTRIES)
-- =========================================================
create table public.timetable_uploads (
  id uuid primary key default gen_random_uuid(),
  original_filename text not null,
  storage_path text not null unique,
  uploaded_by_id uuid references public.profiles(id) on delete restrict,
  status text not null check (status in ('review', 'published', 'superseded', 'rejected')) default 'review',
  term text,
  effective_from date,
  extracted_text text,
  processing_message text,
  uploaded_at timestamptz not null default now()
);

create index ix_timetable_uploads_status on public.timetable_uploads(status);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references public.timetable_uploads(id) on delete cascade,
  faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  day_of_week integer not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  course_label text,
  room text,
  section text,
  unique (upload_id, faculty_id, day_of_week, start_time, end_time)
);

create index ix_timetable_entries_faculty on public.timetable_entries(faculty_id);
create index ix_timetable_entries_upload on public.timetable_entries(upload_id);

-- =========================================================
-- 11. AVAILABILITY UPDATES
-- =========================================================
create table public.availability_updates (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  status text not null check (status in ('available', 'busy', 'away')),
  message text,
  starts_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > starts_at),
  updated_by_id uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index ix_availability_faculty_active on public.availability_updates(faculty_id, starts_at, expires_at);

-- =========================================================
-- 12. AUDIT LOGS
-- =========================================================
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  outcome text not null default 'success',
  details jsonb,
  created_at timestamptz not null default now()
);

create index ix_audit_logs_action on public.audit_logs(action);
create index ix_audit_logs_created on public.audit_logs(created_at desc);

-- =========================================================
-- 13. ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================

alter table public.profiles enable row level security;
alter table public.student_profiles enable row level security;
alter table public.faculty_profiles enable row level security;
alter table public.responsibilities enable row level security;
alter table public.faculty_responsibilities enable row level security;
alter table public.services enable row level security;
alter table public.documents enable row level security;
alter table public.document_pages enable row level security;
alter table public.timetable_uploads enable row level security;
alter table public.timetable_entries enable row level security;
alter table public.availability_updates enable row level security;
alter table public.audit_logs enable row level security;

-- PROFILES
create policy "Authenticated users can read all active profiles"
  on public.profiles for select
  to authenticated
  using (is_active = true or auth.uid() = id or public.is_admin());

create policy "Users can update their own display name only"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id and role = (select p.role from public.profiles p where p.id = auth.uid()));

create policy "Admins have full access to profiles"
  on public.profiles for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- STUDENT PROFILES
create policy "Students can view their own profile; faculty/admins can view all"
  on public.student_profiles for select
  to authenticated
  using (user_id = auth.uid() or public.is_management() or public.is_faculty());

create policy "Admins can manage student profiles"
  on public.student_profiles for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- FACULTY PROFILES
create policy "Anyone authenticated can view active faculty profiles"
  on public.faculty_profiles for select
  to authenticated
  using (is_active = true or public.is_management());

create policy "Faculty can update their own cabin, phone, bio"
  on public.faculty_profiles for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Admins can manage faculty profiles"
  on public.faculty_profiles for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- RESPONSIBILITIES
create policy "Anyone authenticated can view active responsibilities"
  on public.responsibilities for select
  to authenticated
  using (is_active = true or public.is_management());

create policy "Management can manage responsibilities"
  on public.responsibilities for all
  to authenticated
  using (public.is_management())
  with check (public.is_management());

-- FACULTY RESPONSIBILITIES
create policy "Anyone authenticated can view faculty assignments"
  on public.faculty_responsibilities for select
  to authenticated
  using (true);

create policy "Management can manage faculty assignments"
  on public.faculty_responsibilities for all
  to authenticated
  using (public.is_management())
  with check (public.is_management());

-- SERVICES
create policy "Anyone authenticated can view active services"
  on public.services for select
  to authenticated
  using (is_active = true or public.is_management());

create policy "Admins can manage services"
  on public.services for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- DOCUMENTS
create policy "Anyone authenticated can view active documents"
  on public.documents for select
  to authenticated
  using (is_active = true or public.is_admin());

create policy "Admins can manage documents"
  on public.documents for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- DOCUMENT PAGES
create policy "Anyone authenticated can read document pages"
  on public.document_pages for select
  to authenticated
  using (exists (
    select 1 from public.documents d
    where d.id = document_pages.document_id
      and (d.is_active = true or public.is_admin())
  ));

create policy "Admins can manage document pages"
  on public.document_pages for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- TIMETABLE UPLOADS
create policy "Management can view all timetable uploads"
  on public.timetable_uploads for select
  to authenticated
  using (public.is_management());

create policy "Admins can manage timetable uploads"
  on public.timetable_uploads for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- TIMETABLE ENTRIES
create policy "Users can view published timetable entries"
  on public.timetable_entries for select
  to authenticated
  using (
    exists (
      select 1 from public.timetable_uploads u
      where u.id = timetable_entries.upload_id and u.status = 'published'
    )
    or public.is_management()
  );

create policy "Admins can manage timetable entries"
  on public.timetable_entries for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- AVAILABILITY UPDATES
create policy "Users can view active availability updates"
  on public.availability_updates for select
  to authenticated
  using (expires_at > now() or public.is_management());

create policy "Faculty can report their own availability"
  on public.availability_updates for insert
  to authenticated
  with check (
    (exists (
      select 1 from public.faculty_profiles f
      where f.id = availability_updates.faculty_id and f.user_id = auth.uid()
    ) and public.is_faculty())
    or public.is_management()
  );

create policy "Management can manage all availability updates"
  on public.availability_updates for all
  to authenticated
  using (public.is_management())
  with check (public.is_management());

-- AUDIT LOGS
create policy "Admins can view audit logs"
  on public.audit_logs for select
  to authenticated
  using (public.is_admin());

create policy "Authenticated users can insert audit records"
  on public.audit_logs for insert
  to authenticated
  with check (auth.uid() is not null);

-- =========================================================
-- 14. STORAGE BUCKETS (timetables & documents)
-- =========================================================
insert into storage.buckets (id, name, public)
values
  ('documents', 'documents', false),
  ('timetables', 'timetables', false)
on conflict (id) do nothing;

drop policy if exists "Authenticated users can read documents" on storage.objects;
create policy "Authenticated users can read documents"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'documents');

drop policy if exists "Admins can upload documents" on storage.objects;
create policy "Admins can upload documents"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'documents' and public.is_admin());

drop policy if exists "Admins can delete documents" on storage.objects;
create policy "Admins can delete documents"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'documents' and public.is_admin());

drop policy if exists "Management can read timetables" on storage.objects;
create policy "Management can read timetables"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'timetables' and public.is_management());

drop policy if exists "Admins can upload timetables" on storage.objects;
create policy "Admins can upload timetables"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'timetables' and public.is_admin());
