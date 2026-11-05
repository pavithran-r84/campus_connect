-- ====================================================================
-- CAMPUS CONNECT MIGRATION 07: VERIFICATION QUERY
-- File: supabase/07_verify.sql
-- Run as: postgres in Supabase SQL Editor
-- Inspects the database state and verifies all deployed components
-- ====================================================================

-- 1. List all public tables
SELECT table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- 2. List all Row Level Security (RLS) policies on public tables
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. List all custom functions in schema public (verify SECURITY DEFINER)
SELECT 
  p.proname AS function_name,
  CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'INVOKER' END AS security_type,
  pg_get_function_result(p.oid) AS return_type
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

-- 4. List triggers on auth.users
SELECT trigger_name, event_manipulation, event_object_table, action_statement
FROM information_schema.triggers
WHERE event_object_schema = 'auth' AND event_object_table = 'users';

-- 5. Inspect existing accounts in public.profiles
SELECT id, email, role, display_name, is_active, created_at
FROM public.profiles
ORDER BY created_at DESC;
