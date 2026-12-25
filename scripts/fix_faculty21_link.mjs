#!/usr/bin/env node
// ====================================================================
// CAMPUS CONNECT TARGETED DATA FIX: RESTORE FAC_21 LINK & REMOVE TYPO USER
// File: scripts/fix_faculty21_link.mjs
//
// Usage (Command Prompt):
//   set SUPABASE_URL=https://<ref>.supabase.co
//   set SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
//   node scripts/fix_faculty21_link.mjs --dry-run
//   node scripts/fix_faculty21_link.mjs
// ====================================================================

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TARGET_FACULTY_ID = 'FAC_21';
const CORRECT_USER_ID = 'f98803b5-fcc8-4776-b457-3ea88e651f7e';
const CORRECT_EMAIL = 'faculty21@kare.ac.in';
const WRONG_USER_ID = '63c3283e-6a30-4ddc-90ed-8b4869c1765d';
const WRONG_EMAIL = 'facutly38@kare.ac.in';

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

function askConfirmation(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
  const serviceKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (!supabaseUrl || !serviceKey) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are required.');
    process.exit(1);
  }

  if (serviceKey.startsWith('sb_publishable_')) {
    console.error('Error: SUPABASE_SERVICE_ROLE_KEY contains the publishable anon key, not the service_role key.');
    process.exit(1);
  }

  try {
    const parts = serviceKey.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
      if (payload.role === 'anon') {
        console.error('Error: SUPABASE_SERVICE_ROLE_KEY has role="anon". Provide the service_role secret key.');
        process.exit(1);
      }
    }
  } catch {
    // Non-JWT secret formats handled by Supabase client
  }

  const createClient = await loadSupabase();
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log('\n======================================================');
  console.log(' CAMPUS CONNECT TARGETED DATA FIX: FAC_21');
  console.log(` Mode: ${isDryRun ? 'DRY-RUN (no changes will be written)' : 'INTERACTIVE LIVE FIX'}`);
  console.log('======================================================\n');

  // 1. Inspect current rows
  const { data: facRow, error: facErr } = await supabase
    .from('faculty_profiles')
    .select('id, faculty_id, faculty_alias, full_name, email, user_id')
    .eq('faculty_id', TARGET_FACULTY_ID)
    .maybeSingle();
  if (facErr) throw facErr;
  if (!facRow) {
    throw new Error(`faculty_profiles row with faculty_id='${TARGET_FACULTY_ID}' was not found.`);
  }

  const [correctAuthRes, wrongAuthRes, correctProfRes, wrongProfRes] = await Promise.all([
    supabase.auth.admin.getUserById(CORRECT_USER_ID),
    supabase.auth.admin.getUserById(WRONG_USER_ID),
    supabase.from('profiles').select('id, email, role, display_name, is_active').eq('id', CORRECT_USER_ID).maybeSingle(),
    supabase.from('profiles').select('id, email, role, display_name, is_active').eq('id', WRONG_USER_ID).maybeSingle(),
  ]);

  const correctAuthUser = correctAuthRes.data?.user || null;
  const wrongAuthUser = wrongAuthRes.data?.user || null;

  console.log('--- CURRENT STATE ---');
  console.log('1) faculty_profiles (FAC_21):');
  console.log(JSON.stringify(facRow, null, 2));

  console.log(`\n2) Correct Auth User (${CORRECT_USER_ID}):`);
  console.log(JSON.stringify({
    auth: correctAuthUser ? {
      id: correctAuthUser.id,
      email: correctAuthUser.email,
      email_confirmed_at: correctAuthUser.email_confirmed_at,
      created_at: correctAuthUser.created_at,
    } : null,
    profile: correctProfRes.data || null,
  }, null, 2));

  console.log(`\n3) Mistaken Typo Auth User (${WRONG_USER_ID}):`);
  console.log(JSON.stringify({
    auth: wrongAuthUser ? {
      id: wrongAuthUser.id,
      email: wrongAuthUser.email,
      email_confirmed_at: wrongAuthUser.email_confirmed_at,
      created_at: wrongAuthUser.created_at,
    } : null,
    profile: wrongProfRes.data || null,
  }, null, 2));

  // Safety validations
  if (!correctAuthUser) {
    throw new Error(`Correct auth user ${CORRECT_USER_ID} does not exist in auth.users.`);
  }
  if ((correctAuthUser.email || '').toLowerCase() !== CORRECT_EMAIL) {
    throw new Error(`Safety stop: Auth user ${CORRECT_USER_ID} has unexpected email "${correctAuthUser.email}" (expected "${CORRECT_EMAIL}").`);
  }
  if (wrongAuthUser && (wrongAuthUser.email || '').toLowerCase() !== WRONG_EMAIL) {
    throw new Error(`Safety stop: Auth user ${WRONG_USER_ID} has unexpected email "${wrongAuthUser.email}" (expected "${WRONG_EMAIL}").`);
  }

  console.log('\n--- PLANNED ACTIONS ---');
  console.log(`  1. Update public.faculty_profiles WHERE faculty_id = '${TARGET_FACULTY_ID}' (id=${facRow.id}) -> SET user_id = '${CORRECT_USER_ID}' (${CORRECT_EMAIL}).`);
  if (wrongAuthUser) {
    console.log(`  2. Delete mistaken Auth user '${WRONG_USER_ID}' (${WRONG_EMAIL}) via supabase.auth.admin.deleteUser().`);
  } else {
    console.log(`  2. Auth user '${WRONG_USER_ID}' already absent (skip deleteUser).`);
  }
  if (wrongProfRes.data) {
    console.log(`  3. Delete orphaned public.profiles row '${WRONG_USER_ID}' (${wrongProfRes.data.email}) if still present after Auth delete.`);
  } else {
    console.log(`  3. public.profiles row '${WRONG_USER_ID}' already absent (nothing to delete).`);
  }
  console.log('  4. Re-run scripts/report_mismatched_profiles.mjs to confirm zero mismatches remain.');

  if (isDryRun) {
    console.log('\n[DRY-RUN] Complete. No changes were written.\n');
    return;
  }

  const answer = await askConfirmation('\nType "yes" to execute these changes (anything else aborts): ');
  if (answer !== 'yes') {
    console.log('Aborted. No changes were made.');
    return;
  }

  // Step 2: Restore FAC_21 user_id
  console.log(`\nUpdating faculty_profiles ${TARGET_FACULTY_ID}...`);
  const { data: updatedFac, error: updErr } = await supabase
    .from('faculty_profiles')
    .update({ user_id: CORRECT_USER_ID })
    .eq('id', facRow.id)
    .eq('faculty_id', TARGET_FACULTY_ID)
    .select('id, faculty_id, faculty_alias, email, user_id')
    .single();
  if (updErr) throw updErr;
  console.log('Updated faculty_profiles row:', JSON.stringify(updatedFac));

  // Step 3: Delete mistaken auth user + orphaned profile row
  if (wrongAuthUser) {
    console.log(`Deleting mistaken auth user ${WRONG_USER_ID} (${WRONG_EMAIL})...`);
    const { error: delAuthErr } = await supabase.auth.admin.deleteUser(WRONG_USER_ID);
    if (delAuthErr) throw delAuthErr;
    console.log('Deleted auth user successfully.');
  }

  const { error: delProfErr } = await supabase
    .from('profiles')
    .delete()
    .eq('id', WRONG_USER_ID);
  if (delProfErr) throw delProfErr;
  console.log(`Cleaned up public.profiles row for ${WRONG_USER_ID} (if any remained).`);

  // Step 4: Re-run report_mismatched_profiles.mjs
  console.log('\nRe-running scripts/report_mismatched_profiles.mjs to verify zero mismatches...');
  execFileSync(process.execPath, [path.join(__dirname, 'report_mismatched_profiles.mjs')], {
    stdio: 'inherit',
    env: process.env,
  });
}

main().catch((err) => {
  console.error('\nFatal error during FAC_21 fix:', err);
  process.exit(1);
});
