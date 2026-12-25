#!/usr/bin/env node
// ====================================================================
// CAMPUS CONNECT READ-ONLY ACCOUNT / PROFILE MISMATCH REPORT
// File: scripts/report_mismatched_profiles.mjs
//
// Read-only diagnostic script (writes ZERO changes to the database).
// Lists:
//   1. Duplicate user_id bindings shared across faculty_profiles or student_profiles
//   2. faculty_profiles rows whose user_id is NULL or points to a profile/auth email
//      that disagrees with the faculty row's own email / faculty_alias
//   3. student_profiles rows whose user_id is NULL or points to a profile/auth email
//      that disagrees with {register_number}@kare.ac.in (excluding legacy STU_* accounts)
//   4. Orphan faculty/hod/student profiles rows with no linked directory profile
//
// Usage (Command Prompt):
//   set SUPABASE_URL=https://<ref>.supabase.co
//   set SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
//   node scripts/report_mismatched_profiles.mjs
// ====================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function loadSupabase() {
  try {
    const mod = await import('@supabase/supabase-js');
    return mod.createClient;
  } catch {
    const localPath = path.resolve(ROOT_DIR, 'frontend/node_modules/@supabase/supabase-js/dist/index.mjs');
    if (fs.existsSync(localPath)) {
      const mod = await import(`file://${localPath.replace(/\\/g, '/')}`);
      return mod.createClient;
    }
    throw new Error('Could not find @supabase/supabase-js. Run npm install in frontend/.');
  }
}

async function listAllAuthUsers(supabase) {
  const byId = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const batch = data?.users || [];
    for (const u of batch) byId.set(u.id, u);
    if (batch.length < 1000) break;
    page++;
  }
  return byId;
}

async function main() {
  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
  const serviceKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (!supabaseUrl || !serviceKey) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are required.');
    console.error('  set SUPABASE_URL=https://<ref>.supabase.co');
    console.error('  set SUPABASE_SERVICE_ROLE_KEY=<service_role_key>');
    console.error('  node scripts/report_mismatched_profiles.mjs');
    process.exit(1);
  }

  const createClient = await loadSupabase();
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const [authById, profRes, facRes, stuRes] = await Promise.all([
    listAllAuthUsers(supabase),
    supabase.from('profiles').select('id, email, role, display_name, is_active, created_at'),
    supabase.from('faculty_profiles').select('id, user_id, faculty_id, faculty_alias, full_name, email, is_active'),
    supabase.from('student_profiles').select('id, user_id, student_id, register_number, class_code'),
  ]);

  if (profRes.error) throw profRes.error;
  if (facRes.error) throw facRes.error;
  if (stuRes.error) throw stuRes.error;

  const profiles = profRes.data || [];
  const profileById = new Map(profiles.map((p) => [p.id, p]));
  const faculty = facRes.data || [];
  const students = stuRes.data || [];

  const facultyIssues = [];
  const studentIssues = [];
  const userIdUsage = new Map();

  const recordUsage = (userId, label) => {
    if (!userId) return;
    if (!userIdUsage.has(userId)) userIdUsage.set(userId, []);
    userIdUsage.get(userId).push(label);
  };

  for (const f of faculty) {
    recordUsage(f.user_id, `faculty_profiles:${f.faculty_id} (${f.email || 'no-email'})`);
    const linkedProfile = f.user_id ? profileById.get(f.user_id) : null;
    const linkedAuth = f.user_id ? authById.get(f.user_id) : null;
    const linkedEmail = (linkedAuth?.email || linkedProfile?.email || '').toLowerCase();
    const rowEmail = (f.email || '').trim().toLowerCase();
    const alias = (f.faculty_alias || '').trim().toLowerCase();
    const expectedAliasEmail = alias === 'faculty2' ? 'hod@kare.ac.in' : (alias ? `${alias}@kare.ac.in` : '');

    if (!f.user_id) {
      facultyIssues.push({
        faculty_id: f.faculty_id,
        faculty_alias: f.faculty_alias,
        full_name: f.full_name,
        row_email: f.email,
        issue: 'MISSING_USER_ID (not linked to any auth user)',
      });
      continue;
    }

    if (!linkedAuth || !linkedProfile) {
      facultyIssues.push({
        faculty_id: f.faculty_id,
        faculty_alias: f.faculty_alias,
        user_id: f.user_id,
        issue: `BROKEN_USER_ID (auth=${Boolean(linkedAuth)}, profile=${Boolean(linkedProfile)})`,
      });
      continue;
    }

    const matchesRowEmail = Boolean(rowEmail && linkedEmail === rowEmail);
    const matchesAliasEmail = Boolean(expectedAliasEmail && linkedEmail === expectedAliasEmail);

    if (!matchesRowEmail || (expectedAliasEmail && !matchesAliasEmail)) {
      facultyIssues.push({
        faculty_id: f.faculty_id,
        faculty_alias: f.faculty_alias,
        full_name: f.full_name,
        user_id: f.user_id,
        faculty_row_email: rowEmail || '—',
        expected_alias_email: expectedAliasEmail || '—',
        linked_auth_email: linkedEmail || '—',
        auth_confirmed: Boolean(linkedAuth.email_confirmed_at),
        issue: 'EMAIL_OR_ALIAS_MISMATCH',
      });
    }
  }

  for (const s of students) {
    const regNo = String(s.register_number || s.student_id || '').trim();
    recordUsage(s.user_id, `student_profiles:${regNo || s.id}`);
    const linkedProfile = s.user_id ? profileById.get(s.user_id) : null;
    const linkedAuth = s.user_id ? authById.get(s.user_id) : null;
    const linkedEmail = (linkedAuth?.email || linkedProfile?.email || '').toLowerCase();

    if (!s.user_id) {
      studentIssues.push({
        id: s.id,
        register_number: regNo || '—',
        class_code: s.class_code || '—',
        issue: 'MISSING_USER_ID (not linked to any auth user)',
      });
      continue;
    }

    if (!linkedAuth || !linkedProfile) {
      studentIssues.push({
        id: s.id,
        register_number: regNo || '—',
        user_id: s.user_id,
        issue: `BROKEN_USER_ID (auth=${Boolean(linkedAuth)}, profile=${Boolean(linkedProfile)})`,
      });
      continue;
    }

    const isLegacyDemo = regNo.startsWith('STU_') && /^student[123]@kare\.ac\.in$/.test(linkedEmail);
    const expectedEmail = regNo && !regNo.startsWith('STU_') ? `${regNo.toLowerCase()}@kare.ac.in` : '';
    if (!isLegacyDemo && expectedEmail && linkedEmail !== expectedEmail) {
      studentIssues.push({
        id: s.id,
        register_number: regNo,
        user_id: s.user_id,
        expected_email: expectedEmail,
        linked_auth_email: linkedEmail,
        auth_confirmed: Boolean(linkedAuth.email_confirmed_at),
        issue: 'REGISTER_EMAIL_MISMATCH',
      });
    }
  }

  const duplicateBindings = [];
  for (const [uid, refs] of userIdUsage.entries()) {
    if (refs.length > 1) {
      duplicateBindings.push({ user_id: uid, auth_email: authById.get(uid)?.email || profileById.get(uid)?.email || '—', refs });
    }
  }

  const linkedFacultyIds = new Set(faculty.map((f) => f.user_id).filter(Boolean));
  const linkedStudentIds = new Set(students.map((s) => s.user_id).filter(Boolean));
  const orphanProfiles = [];
  for (const p of profiles) {
    if ((p.role === 'faculty' || p.role === 'hod') && !linkedFacultyIds.has(p.id)) {
      orphanProfiles.push({ id: p.id, email: p.email, role: p.role, display_name: p.display_name, issue: 'NO_FACULTY_PROFILE' });
    } else if (p.role === 'student' && !linkedStudentIds.has(p.id)) {
      orphanProfiles.push({ id: p.id, email: p.email, role: p.role, display_name: p.display_name, issue: 'NO_STUDENT_PROFILE' });
    }
  }

  console.log('\n======================================================');
  console.log(' CAMPUS CONNECT PROFILE / USER_ID MISMATCH REPORT');
  console.log('======================================================');
  console.log(`Checked: ${authById.size} auth users, ${profiles.length} profiles, ${faculty.length} faculty, ${students.length} students\n`);

  console.log(`1. Duplicate user_id bindings (${duplicateBindings.length}):`);
  console.log(JSON.stringify(duplicateBindings, null, 2));

  console.log(`\n2. Faculty profile mismatches (${facultyIssues.length}):`);
  console.log(JSON.stringify(facultyIssues, null, 2));

  console.log(`\n3. Student profile mismatches (${studentIssues.length}):`);
  console.log(JSON.stringify(studentIssues, null, 2));

  console.log(`\n4. Orphan profiles without directory rows (${orphanProfiles.length}):`);
  console.log(JSON.stringify(orphanProfiles, null, 2));
  console.log('======================================================\n');
}

main().catch((err) => {
  console.error('Fatal error during audit:', err);
  process.exit(1);
});
