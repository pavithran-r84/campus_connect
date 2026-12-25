#!/usr/bin/env node
// ====================================================================
// CAMPUS CONNECT ONE-OFF PASSWORD RESET / CREDENTIALS SYNC SCRIPT
// File: scripts/reset_credentials.mjs
//
// Resets/confirms Supabase Auth passwords using the Admin API so that:
//   1. Every account in output/credentials.csv has its exact password and
//      email_confirm: true in Supabase Auth.
//   2. Any student_profiles record with a register_number (e.g. 99240040112)
//      missing an Auth account or password gets {reg}@kare.ac.in created/reset
//      with password = {reg} and user_id linked.
//
// Usage (Command Prompt):
//   set SUPABASE_URL=https://<ref>.supabase.co
//   set SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
//   node scripts/reset_credentials.mjs --dry-run
//   node scripts/reset_credentials.mjs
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

// RFC-4180 CSV parser preserving exact password characters (no trimming of field values)
function parseCSVExact(content) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(field);
      field = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && next === '\n') i++;
      row.push(field);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
}

async function listAllAuthUsers(supabase) {
  const map = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users || [];
    for (const u of users) {
      if (u.email) map.set(u.email.toLowerCase(), u);
    }
    if (users.length < 1000) break;
    page++;
  }
  return map;
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const credPath = path.resolve(ROOT_DIR, 'output/credentials.csv');

  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
  const serviceKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (!supabaseUrl || !serviceKey) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are required.');
    process.exit(1);
  }

  const createClient = await loadSupabase();
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`\n======================================================`);
  console.log(' CAMPUS CONNECT CREDENTIAL PASSWORD SYNC');
  console.log(` Mode: ${isDryRun ? 'DRY-RUN (No changes written)' : 'LIVE RESET'}`);
  console.log(`======================================================\n`);

  const authByEmail = await listAllAuthUsers(supabase);
  console.log(`Loaded ${authByEmail.size} existing Supabase Auth user(s).`);

  const stats = { reset: 0, created: 0, linked_students: 0, errors: 0 };

  // 1. Sync every user listed in output/credentials.csv
  if (fs.existsSync(credPath)) {
    const csvRows = parseCSVExact(fs.readFileSync(credPath, 'utf8'));
    console.log(`Found ${csvRows.length} rows in output/credentials.csv.`);

    for (const row of csvRows) {
      const email = String(row.email || '').trim().toLowerCase();
      const password = String(row.generated_password ?? '');
      const role = String(row.role || 'student').trim() || 'student';
      const displayName = String(row.display_name || email.split('@')[0]).trim();

      if (!email || !password) {
        console.warn(`  [Skip] Invalid CSV row for "${email}" (missing email or password).`);
        continue;
      }

      const existing = authByEmail.get(email);
      try {
        if (existing) {
          if (isDryRun) {
            console.log(`  [DRY-RUN] Would reset password & confirm: ${email} (role=${role})`);
          } else {
            const { error } = await supabase.auth.admin.updateUserById(existing.id, {
              password,
              email_confirm: true,
              user_metadata: { ...(existing.user_metadata || {}), role, display_name: displayName },
            });
            if (error) throw error;
            await supabase.from('profiles').upsert({
              id: existing.id,
              email,
              role,
              display_name: displayName,
              is_active: true,
              updated_at: new Date().toISOString(),
            });
          }
          stats.reset++;
        } else {
          if (isDryRun) {
            console.log(`  [DRY-RUN] Would create confirmed auth user: ${email} (role=${role})`);
          } else {
            const { data: created, error } = await supabase.auth.admin.createUser({
              email,
              password,
              email_confirm: true,
              user_metadata: { role, display_name: displayName },
            });
            if (error) throw error;
            authByEmail.set(email, created.user);
            await supabase.from('profiles').upsert({
              id: created.user.id,
              email,
              role,
              display_name: displayName,
              is_active: true,
              updated_at: new Date().toISOString(),
            });
          }
          stats.created++;
        }
      } catch (err) {
        stats.errors++;
        console.error(`  [Error] ${email}: ${err.message}`);
      }
    }
  } else {
    console.log('No output/credentials.csv found; skipping CSV sync.');
  }

  // 2. Ensure unlinked student_profiles with register numbers have {reg}@kare.ac.in accounts
  const { data: stuRows, error: stuErr } = await supabase
    .from('student_profiles')
    .select('id, user_id, register_number, student_id');
  if (stuErr) throw stuErr;

  for (const stu of stuRows || []) {
    const regNo = String(stu.register_number || stu.student_id || '').trim();
    if (!regNo || regNo.startsWith('STU_')) continue;
    const stuEmail = `${regNo.toLowerCase()}@kare.ac.in`;
    const existing = authByEmail.get(stuEmail);

    try {
      let userId = existing?.id || null;
      if (!existing) {
        if (isDryRun) {
          console.log(`  [DRY-RUN] Would create student auth user ${stuEmail} (initial password = register_number)`);
        } else {
          const { data: created, error } = await supabase.auth.admin.createUser({
            email: stuEmail,
            password: regNo,
            email_confirm: true,
            user_metadata: { role: 'student', display_name: regNo, register_number: regNo },
          });
          if (error) throw error;
          userId = created.user.id;
          authByEmail.set(stuEmail, created.user);
        }
        stats.created++;
      } else if (!stu.user_id) {
        if (isDryRun) {
          console.log(`  [DRY-RUN] Would reset & link existing student ${stuEmail}`);
        } else {
          const { error } = await supabase.auth.admin.updateUserById(existing.id, {
            password: regNo,
            email_confirm: true,
          });
          if (error) throw error;
        }
        stats.reset++;
      }

      if (userId && !stu.user_id && !isDryRun) {
        await supabase.from('profiles').upsert({
          id: userId,
          email: stuEmail,
          role: 'student',
          display_name: regNo,
          is_active: true,
          updated_at: new Date().toISOString(),
        });
        await supabase.from('student_profiles').update({ user_id: userId }).eq('id', stu.id);
        stats.linked_students++;
      }
    } catch (err) {
      stats.errors++;
      console.error(`  [Error] Student ${stuEmail}: ${err.message}`);
    }
  }

  console.log('\n======================================================');
  console.log(' SYNC SUMMARY');
  console.log(` Passwords reset/confirmed: ${stats.reset}`);
  console.log(` Missing Auth users created: ${stats.created}`);
  console.log(` Student profiles linked:    ${stats.linked_students}`);
  console.log(` Errors:                     ${stats.errors}`);
  console.log('======================================================\n');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
