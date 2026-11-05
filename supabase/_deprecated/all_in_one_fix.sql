-- Campus Connect - Complete All-in-One Auth & Admin Setup
-- Institution: KARE | Department: CSE

create extension if not exists "pgcrypto";
create extension if not exists "uuid-ossp";

-- 1. Grant permissions to auth daemon
grant usage on schema public to supabase_auth_admin;
grant all on table public.profiles to supabase_auth_admin;
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- 2. Clear old broken records
delete from auth.identities where user_id in (select id from auth.users where email = 'admin@kare.ac.in');
delete from auth.users where email = 'admin@kare.ac.in';

-- 3. Create Admin user in auth.users and auth.identities in a single transaction
do $$
declare
  v_admin_id uuid := gen_random_uuid();
  v_email text := 'admin@kare.ac.in';
  v_password text := 'REDACTED';
  v_encrypted_pw text := crypt(v_password, gen_salt('bf'));
begin

  -- Insert into auth.users
  insert into auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  ) values (
    v_admin_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    v_email,
    v_encrypted_pw,
    now(),
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    '{"role": "admin", "display_name": "CSE Administrator"}'::jsonb,
    now(),
    now()
  );

  -- Insert into auth.identities (Required by Supabase GoTrue for email logins)
  insert into auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
  ) values (
    v_admin_id::text,
    v_admin_id,
    format('{"sub": "%s", "email": "%s"}', v_admin_id::text, v_email)::jsonb,
    'email',
    v_admin_id::text,
    now(),
    now(),
    now()
  );

  -- Upsert into public.profiles with admin role
  insert into public.profiles (id, email, role, display_name, is_active)
  values (v_admin_id, v_email, 'admin', 'CSE Administrator', true)
  on conflict (id) do update set role = 'admin', is_active = true;

end $$;
