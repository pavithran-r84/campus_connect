-- Campus Connect - Initial Administrative and Demo Accounts Seed
-- Institution: KARE | Department: CSE

do $$
declare
  v_admin_id uuid := 'a0000000-0000-0000-0000-000000000001';
  v_hod_id   uuid := 'a0000000-0000-0000-0000-000000000002';
  v_fac_id   uuid := 'a0000000-0000-0000-0000-000000000003';
  v_stu_id   uuid := 'a0000000-0000-0000-0000-000000000004';
  
  -- Passwords encrypted with Blowfish bcrypt (Cost factor 10)
  -- admin123!    -> $2a$10$wT0qV8104E9u3PqXlE0y9e3pI3oBvQvY2zJ4o9k1w3qZ6k4e3r4e2
  -- All accounts below use password: REDACTED
  v_pw_hash text := crypt('REDACTED', gen_salt('bf'));
begin

  -- 1. ADMIN ACCOUNT (admin@kare.ac.in)
  if not exists (select 1 from auth.users where email = 'admin@kare.ac.in') then
    insert into auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
    ) values (
      v_admin_id, '00000000-0000-0000-0000-000000000000',
      'admin@kare.ac.in', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"role":"admin","display_name":"CSE Administrator"}',
      now(), now(), 'authenticated', 'authenticated'
    );
  end if;

  -- 2. HOD / COORDINATOR ACCOUNT (hod.cse@kare.ac.in)
  if not exists (select 1 from auth.users where email = 'hod.cse@kare.ac.in') then
    insert into auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
    ) values (
      v_hod_id, '00000000-0000-0000-0000-000000000000',
      'hod.cse@kare.ac.in', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"role":"hod","display_name":"Dr. HOD CSE"}',
      now(), now(), 'authenticated', 'authenticated'
    );
  end if;

  -- 3. FACULTY ACCOUNT (faculty.cse@kare.ac.in)
  if not exists (select 1 from auth.users where email = 'faculty.cse@kare.ac.in') then
    insert into auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
    ) values (
      v_fac_id, '00000000-0000-0000-0000-000000000000',
      'faculty.cse@kare.ac.in', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"role":"faculty","display_name":"Prof. K. Ramesh"}',
      now(), now(), 'authenticated', 'authenticated'
    );
  end if;

  -- 4. STUDENT ACCOUNT (student.cse@kare.ac.in)
  if not exists (select 1 from auth.users where email = 'student.cse@kare.ac.in') then
    insert into auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
    ) values (
      v_stu_id, '00000000-0000-0000-0000-000000000000',
      'student.cse@kare.ac.in', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"role":"student","display_name":"CSE Student"}',
      now(), now(), 'authenticated', 'authenticated'
    );
  end if;

  -- Link Faculty Profile for Prof. K. Ramesh
  if not exists (select 1 from public.faculty_profiles where faculty_id = 'CSE-001') then
    insert into public.faculty_profiles (
      id, faculty_id, user_id, full_name, designation, email, cabin, is_active
    ) values (
      gen_random_uuid(), 'CSE-001', v_fac_id, 'Prof. K. Ramesh',
      'Associate Professor', 'faculty.cse@kare.ac.in', 'Tech Block 304', true
    );
  end if;

  -- Link Student Profile
  if not exists (select 1 from public.student_profiles where student_id = '9921004001') then
    insert into public.student_profiles (
      user_id, student_id, section, year
    ) values (
      v_stu_id, '9921004001', 'CSE-A', 3
    );
  end if;

end $$;
