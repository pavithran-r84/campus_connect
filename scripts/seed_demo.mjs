#!/usr/bin/env node
// ====================================================================
// CAMPUS CONNECT DEMO DATA LOADER
// File: scripts/seed_demo.mjs
// Usage (Command Prompt):
//   set SUPABASE_URL=https://<ref>.supabase.co
//   set SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
//   node scripts/seed_demo.mjs --dry-run
//   node scripts/seed_demo.mjs
// Or with pre-parsed JSON:
//   node scripts/seed_demo.mjs --from-json parsed.json [--dry-run]
// ====================================================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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

function generateSecurePassword(length = 16) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+';
  const bytes = crypto.randomBytes(length);
  let res = '';
  for (let i = 0; i < length; i++) {
    res += chars[bytes[i] % chars.length];
  }
  return res;
}

async function getParsedTimetable(options) {
  if (options.fromJson) {
    const jsonPath = path.resolve(ROOT_DIR, options.fromJson);
    if (!fs.existsSync(jsonPath)) {
      throw new Error(`JSON file not found at ${jsonPath}`);
    }
    console.log(`[Source] Reading parsed timetable from JSON file: ${options.fromJson}`);
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  }

  const pdfPath = path.resolve(ROOT_DIR, options.pdf);
  if (!fs.existsSync(pdfPath)) {
    // Check fallback parsed.json if available
    const fallbackJson = path.resolve(ROOT_DIR, 'parsed.json');
    if (fs.existsSync(fallbackJson)) {
      console.log(`[Source] PDF not found at ${options.pdf}; using fallback parsed.json`);
      return JSON.parse(fs.readFileSync(fallbackJson, 'utf8'));
    }
    throw new Error(`PDF file not found at ${pdfPath} and no --from-json file provided.`);
  }

  console.log(`[Source] Calling timetable parser API at ${options.apiUrl} with ${options.pdf}...`);
  try {
    const form = new FormData();
    const buffer = fs.readFileSync(pdfPath);
    const blob = new Blob([buffer], { type: 'application/pdf' });
    form.append('file', blob, path.basename(pdfPath));

    const res = await fetch(options.apiUrl, {
      method: 'POST',
      body: form,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText}`);
    }
    return await res.json();
  } catch (err) {
    const fallbackJson = path.resolve(ROOT_DIR, 'parsed.json');
    if (fs.existsSync(fallbackJson)) {
      console.warn(`[Warning] Parser API call failed (${err.message}). Using local parsed.json fallback.`);
      return JSON.parse(fs.readFileSync(fallbackJson, 'utf8'));
    }
    throw new Error(
      `Failed to call parser API at ${options.apiUrl} (${err.message}). ` +
      `Ensure FastAPI server is running or provide --from-json <path>.`
    );
  }
}

function select30Pages(parsedData) {
  const pageCount = parsedData.page_count || 64;
  const entries = parsedData.entries || [];

  const pagesWith24S01 = new Set();
  for (const entry of entries) {
    if (entry.class_code === '24S01') {
      pagesWith24S01.add(entry.page_number);
    }
  }

  const chosen = [];
  const seenPages = new Set();

  // 1. HOD page 2
  chosen.push({
    page_number: 2,
    alias: 'faculty2',
    reason: 'HOD page (Head of Department)',
  });
  seenPages.add(2);

  // 2. Every page with at least one entry for class 24S01
  const sortedClassPages = Array.from(pagesWith24S01).sort((a, b) => a - b);
  for (const p of sortedClassPages) {
    if (!seenPages.has(p)) {
      chosen.push({
        page_number: p,
        alias: `faculty${p}`,
        reason: 'Teaches class 24S01',
      });
      seenPages.add(p);
    }
  }

  // 3. Earliest remaining pages until 30
  for (let p = 1; p <= pageCount; p++) {
    if (chosen.length >= 30) break;
    if (!seenPages.has(p)) {
      chosen.push({
        page_number: p,
        alias: `faculty${p}`,
        reason: 'Sequential fill up to 30 pages',
      });
      seenPages.add(p);
    }
  }

  return { chosen, seenPages };
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');

  let fromJson = '';
  let pdfPath = 'private/Faculty-TT-03-07-26.pdf';
  let apiUrl = 'http://127.0.0.1:8000/api/timetable/parse';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from-json' && args[i + 1]) {
      fromJson = args[i + 1];
      i++;
    } else if (args[i] === '--pdf' && args[i + 1]) {
      pdfPath = args[i + 1];
      i++;
    } else if (args[i] === '--api-url' && args[i + 1]) {
      apiUrl = args[i + 1];
      i++;
    }
  }

  console.log('\n======================================================');
  console.log(' CAMPUS CONNECT DEMO DATA SEEDER');
  console.log(` Mode: ${isDryRun ? 'DRY-RUN (Simulated)' : 'LIVE SEEDING'}`);
  console.log('======================================================\n');

  // Step 1: Get parsed data
  const parsedData = await getParsedTimetable({ fromJson, pdf: pdfPath, apiUrl });

  // Step 2: Select 30 pages
  const { chosen: selectedPages, seenPages } = select30Pages(parsedData);

  console.log(`Selected ${selectedPages.length} Pages:`);
  for (const sp of selectedPages) {
    const padNum = String(sp.page_number).padStart(2, ' ');
    const padAlias = sp.alias.padEnd(9, ' ');
    console.log(`  Page ${padNum} [${padAlias}]: ${sp.reason}`);
  }
  console.log('');

  const targetEntries = (parsedData.entries || []).filter((e) => seenPages.has(e.page_number));
  console.log(`Matched ${targetEntries.length} timetable entries across the 30 selected pages.\n`);

  // Step 3: Supabase setup
  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
  const serviceKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (!isDryRun) {
    if (!supabaseUrl || !serviceKey) {
      console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables required for live seeding.');
      console.error('In Command Prompt (do NOT use quotes):');
      console.error('  set SUPABASE_URL=https://<ref>.supabase.co');
      console.error('  set SUPABASE_SERVICE_ROLE_KEY=eyJ...');
      process.exit(1);
    }

    if (serviceKey.startsWith('sb_publishable_')) {
      console.error('\n[Error] The key in SUPABASE_SERVICE_ROLE_KEY is the publishable "anon" key, NOT the secret "service_role" key.');
      console.error('  Go to Supabase Dashboard -> Project Settings (gear) -> API.');
      console.error('  Under "Project API keys", copy the "service_role" secret key (starts with "eyJ...").\n');
      process.exit(1);
    }

    try {
      const parts = serviceKey.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
        if (payload.role === 'anon') {
          console.error('\n[Error] The key in SUPABASE_SERVICE_ROLE_KEY is the public "anon" key (role="anon").');
          console.error('  The demo seeder requires the secret "service_role" key to bypass RLS and use Admin Auth.');
          console.error('  Go to Supabase Dashboard -> Project Settings (gear) -> API.');
          console.error('  Under "Project API keys", copy the "service_role" secret key.\n');
          process.exit(1);
        }
      }
    } catch {}
  }

  let supabase = null;
  const authUsersByEmail = new Map();

  if (supabaseUrl && serviceKey) {
    const createClient = await loadSupabase();
    supabase = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Cache all existing auth users across pages
    let page = 1;
    while (true) {
      const { data: userListData, error: listErr } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
      if (listErr) {
        console.error('\n[Error] Supabase rejected the service_role key when calling the Admin Auth API:');
        console.error(`  ${listErr.message}`);
        console.error('\nPossible causes:');
        console.error('  1. Quotes in Command Prompt: in CMD, `set KEY="val"` includes the quotes in the value.');
        console.error('     Fix: use `set SUPABASE_SERVICE_ROLE_KEY=eyJh...` without quotes.');
        console.error('  2. Wrong key: copied "anon" public key instead of "service_role" secret key.');
        console.error('     Fix: Supabase Dashboard -> Project Settings -> API -> Project API Keys -> service_role.');
        console.error('  3. Incomplete paste: the service_role key is long; ensure the entire string was pasted.\n');
        process.exit(1);
      }
      const batch = userListData?.users || [];
      for (const u of batch) {
        if (u.email) authUsersByEmail.set(u.email.toLowerCase(), u);
      }
      if (batch.length < 1000) break;
      page++;
    }
  }

  const outputDir = path.resolve(ROOT_DIR, 'output');
  const credPath = path.join(outputDir, 'credentials.csv');

  if (!isDryRun) {
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    if (!fs.existsSync(credPath)) {
      fs.writeFileSync(credPath, 'email,role,generated_password,display_name,entity_id,created_at\n', 'utf8');
    }
  }

  const stats = {
    faculty_created: 0,
    faculty_reused: 0,
    students_created: 0,
    students_reused: 0,
    entries_inserted: 0,
    skipped: 0,
    errors: 0,
  };
  const errorDetails = [];

  // Helper to ensure an auth user exists or create it
  async function ensureAuthUser(email, role, displayName, entityId) {
    const normalizedEmail = email.toLowerCase();
    const existing = authUsersByEmail.get(normalizedEmail);
    if (existing) {
      return { id: existing.id, reused: true };
    }

    if (isDryRun || !supabase) {
      return { id: `dry-run-user-${entityId}`, reused: false };
    }

    const password = generateSecurePassword();
    const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { role, display_name: displayName },
    });
    if (createErr) throw createErr;

    fs.appendFileSync(
      credPath,
      `"${normalizedEmail}","${role}","${password}","${displayName}","${entityId}","${new Date().toISOString()}"\n`
    );
    authUsersByEmail.set(normalizedEmail, newUser.user);
    return { id: newUser.user.id, reused: false };
  }

  // Ensure published timetable upload record exists
  let uploadId = null;
  if (!isDryRun && supabase) {
    const { data: existingUpload } = await supabase
      .from('timetable_uploads')
      .select('id')
      .eq('original_filename', 'Faculty-TT-03-07-26.pdf')
      .eq('status', 'published')
      .maybeSingle();

    if (existingUpload) {
      uploadId = existingUpload.id;
    } else {
      const { data: newUpload, error: uErr } = await supabase
        .from('timetable_uploads')
        .insert({
          original_filename: 'Faculty-TT-03-07-26.pdf',
          storage_path: 'timetables/Faculty-TT-03-07-26.pdf',
          status: 'published',
          entry_count: 0,
          processing_message: 'Demo seed published timetable',
        })
        .select('id')
        .single();
      if (uErr) throw uErr;
      uploadId = newUpload.id;
    }
  }

  // Step 4: Seed Faculty and HOD + Timetable Entries
  console.log('Seeding 30 faculty and HOD profiles with timetable entries...');
  for (const sp of selectedPages) {
    const isHod = sp.page_number === 2;
    const alias = sp.alias;
    const email = isHod ? 'hod@kare.ac.in' : `${alias}@kare.ac.in`;
    const role = isHod ? 'hod' : 'faculty';
    const displayName = isHod ? 'Head of Department' : `Faculty ${sp.page_number}`;
    const facultyId = `FAC_${sp.page_number}`;

    try {
      const userRes = await ensureAuthUser(email, role, displayName, facultyId);
      if (userRes.reused) {
        stats.faculty_reused++;
      } else {
        stats.faculty_created++;
      }

      if (!isDryRun && supabase) {
        // Upsert public.profiles
        await supabase.from('profiles').upsert({
          id: userRes.id,
          email,
          role,
          display_name: displayName,
          is_active: true,
          updated_at: new Date().toISOString(),
        });

        // Upsert public.faculty_profiles (match stably by faculty_id/alias/email; never overwrite an unrelated user_id)
        const { data: existingFp } = await supabase
          .from('faculty_profiles')
          .select('id, user_id, email')
          .or(`faculty_alias.eq.${alias},faculty_id.eq.${facultyId},email.ilike.${email}`)
          .maybeSingle();

        let facultyProfileId;
        if (existingFp) {
          if (existingFp.user_id && existingFp.user_id !== userRes.id) {
            throw new Error(
              `Refusing to overwrite user_id on ${facultyId} (already linked to ${existingFp.user_id}, target is ${userRes.id})`
            );
          }
          facultyProfileId = existingFp.id;
          await supabase.from('faculty_profiles').update({
            faculty_id: facultyId,
            user_id: existingFp.user_id || userRes.id,
            faculty_alias: alias,
            full_name: displayName,
            email,
            designation: isHod ? 'Head of Department' : 'Faculty',
            is_active: true,
          }).eq('id', facultyProfileId);
        } else {
          const { data: newFp, error: fpErr } = await supabase.from('faculty_profiles').insert({
            faculty_id: facultyId,
            user_id: userRes.id,
            faculty_alias: alias,
            full_name: displayName,
            email,
            designation: isHod ? 'Head of Department' : 'Faculty',
            is_active: true,
          }).select('id').single();
          if (fpErr) throw fpErr;
          facultyProfileId = newFp.id;
        }

        // Replace timetable entries for this faculty
        const facultyEntries = targetEntries.filter((e) => e.page_number === sp.page_number);
        const { error: delErr } = await supabase
          .from('timetable_entries')
          .delete()
          .eq('faculty_id', facultyProfileId);
        if (delErr) throw delErr;

        if (facultyEntries.length > 0) {
          const rows = facultyEntries.map((e) => ({
            upload_id: uploadId,
            faculty_id: facultyProfileId,
            faculty_alias: alias,
            class_code: e.class_code,
            class_name: e.class_code,
            course_label: e.course_label || null,
            room: e.room || null,
            room_number: e.room || null,
            day_of_week: e.day_of_week,
            period_number: e.period_number,
            start_time: e.start_time,
            end_time: e.end_time,
          }));

          const { error: insErr } = await supabase.from('timetable_entries').insert(rows);
          if (insErr) throw insErr;
          stats.entries_inserted += rows.length;
        }
      } else {
        const facultyEntries = targetEntries.filter((e) => e.page_number === sp.page_number);
        stats.entries_inserted += facultyEntries.length;
      }
    } catch (err) {
      stats.errors++;
      errorDetails.push(`Faculty ${alias} (${email}): ${err.message}`);
    }
  }

  // Step 5: Demo Students (Email format: {register_number}@kare.ac.in, Initial password = register_number)
  console.log('Seeding demo students with register number login...');
  const demoStudents = [
    {
      registerNumber: '99240040112',
      displayName: 'Student 1',
      classCode: '24S01',
      section: '24S01',
      year: 3,
      legacyEmail: 'student1@kare.ac.in',
    },
    {
      registerNumber: '99240040113',
      displayName: 'Student 2',
      classCode: '24S01',
      section: '24S01',
      year: 3,
      legacyEmail: 'student2@kare.ac.in',
    },
    {
      registerNumber: '99240040201',
      displayName: 'Student 3',
      classCode: '24S12',
      section: '24S12',
      year: 3,
      legacyEmail: 'student3@kare.ac.in',
    },
  ];

  for (const stu of demoStudents) {
    const studentEmail = `${stu.registerNumber.toLowerCase()}@kare.ac.in`;
    try {
      // Match strictly on {register_number}@kare.ac.in so legacy student1..3@kare.ac.in demo accounts remain separate/as-is
      let userRes = null;
      if (authUsersByEmail.has(studentEmail)) {
        userRes = { id: authUsersByEmail.get(studentEmail).id, reused: true };
      } else {
        // Initial password equals the register number
        if (isDryRun || !supabase) {
          userRes = { id: `dry-run-student-${stu.registerNumber}`, reused: false };
        } else {
          const password = stu.registerNumber;
          const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
            email: studentEmail,
            password,
            email_confirm: true,
            user_metadata: { role: 'student', display_name: stu.displayName, register_number: stu.registerNumber },
          });
          if (createErr) throw createErr;

          fs.appendFileSync(
            credPath,
            `"${studentEmail}","student","${password}","${stu.displayName}","${stu.registerNumber}","${new Date().toISOString()}"\n`
          );
          authUsersByEmail.set(studentEmail, newUser.user);
          userRes = { id: newUser.user.id, reused: false };
        }
      }

      if (userRes.reused) {
        stats.students_reused++;
      } else {
        stats.students_created++;
      }

      if (!isDryRun && supabase) {
        // Upsert profiles
        await supabase.from('profiles').upsert({
          id: userRes.id,
          email: studentEmail,
          role: 'student',
          display_name: stu.displayName,
          is_active: true,
          updated_at: new Date().toISOString(),
        });

        // Upsert student_profiles with register_number
        const { data: existingStu } = await supabase
          .from('student_profiles')
          .select('id')
          .or(`user_id.eq.${userRes.id},student_id.eq.${stu.registerNumber},register_number.eq.${stu.registerNumber}`)
          .maybeSingle();

        if (existingStu) {
          await supabase.from('student_profiles').update({
            user_id: userRes.id,
            student_id: stu.registerNumber,
            register_number: stu.registerNumber,
            class_code: stu.classCode,
            section: stu.section,
            year: stu.year,
          }).eq('id', existingStu.id);
        } else {
          await supabase.from('student_profiles').insert({
            user_id: userRes.id,
            student_id: stu.registerNumber,
            register_number: stu.registerNumber,
            class_code: stu.classCode,
            section: stu.section,
            year: stu.year,
          });
        }
      }
    } catch (err) {
      stats.errors++;
      errorDetails.push(`Student ${stu.registerNumber} (${studentEmail}): ${err.message}`);
    }
  }

  // Final count update for timetable_uploads
  if (!isDryRun && supabase && uploadId) {
    const { count } = await supabase
      .from('timetable_entries')
      .select('*', { count: 'exact', head: true })
      .eq('upload_id', uploadId);
    if (count !== null) {
      await supabase.from('timetable_uploads').update({ entry_count: count }).eq('id', uploadId);
    }
  }

  // Step 8: Print Summary
  console.log('\n======================================================');
  console.log(` DEMO SEED SUMMARY (${isDryRun ? 'DRY-RUN' : 'LIVE'})`);
  console.log('------------------------------------------------------');
  console.log(` Faculty Accounts Created: ${stats.faculty_created}`);
  console.log(` Faculty Accounts Reused:  ${stats.faculty_reused}`);
  console.log(` Student Accounts Created: ${stats.students_created}`);
  console.log(` Student Accounts Reused:  ${stats.students_reused}`);
  console.log(` Timetable Entries:        ${stats.entries_inserted}`);
  console.log(` Skipped:                  ${stats.skipped}`);
  console.log(` Errors:                   ${stats.errors}`);
  if (errorDetails.length > 0) {
    console.log('\n Error Details:');
    errorDetails.forEach((e) => console.log(`   - ${e}`));
  }
  if (!isDryRun && (stats.faculty_created > 0 || stats.students_created > 0)) {
    console.log(`\n Generated credentials written to: ${credPath}`);
  }
  console.log('======================================================\n');
}

main().catch((err) => {
  console.error('Fatal error during demo seeding:', err.message);
  process.exit(1);
});
