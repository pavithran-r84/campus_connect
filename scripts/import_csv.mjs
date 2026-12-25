#!/usr/bin/env node
// ====================================================================
// CAMPUS CONNECT BATCH CSV IMPORT SCRIPT
// File: scripts/import_csv.mjs
// Usage:
//   node scripts/import_csv.mjs --file data/faculty.csv [--type faculty] [--dry-run]
//   node scripts/import_csv.mjs --file data/students.csv [--type students] [--dry-run]
//   node scripts/import_csv.mjs --file data/responsibilities.csv [--type responsibilities] [--dry-run]
//
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment.
// ====================================================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Helper to dynamically load @supabase/supabase-js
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
    throw new Error('Could not find @supabase/supabase-js. Please run npm install in frontend/.');
  }
}

// Simple RFC 4180 CSV parser
function parseCSV(content) {
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    const nextChar = content[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentField += '"';
        i++; // skip escaped quote
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') i++; // handle CRLF
      currentRow.push(currentField.trim());
      if (currentRow.some((f) => f.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((f) => f.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  return rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] !== undefined ? row[idx] : '';
    });
    return obj;
  });
}

function generateSecurePassword(length = 16) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+';
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

function extractBatchFromClassCode(classCode) {
  if (typeof classCode !== 'string') return null;
  const trimmed = classCode.trim().toUpperCase();
  if (!trimmed) return null;
  const fourDigit = trimmed.match(/^(\d{4})/);
  if (fourDigit) {
    const num = Number(fourDigit[1]);
    return num >= 2000 && num <= 2099 ? num : null;
  }
  const twoDigit = trimmed.match(/^(\d{2})/);
  if (twoDigit) {
    const num = 2000 + Number(twoDigit[1]);
    return num >= 2000 && num <= 2099 ? num : null;
  }
  return null;
}

function calculateYearFromBatch(batch, date = new Date()) {
  if (typeof batch !== 'number' || Number.isNaN(batch) || batch < 2000) return null;
  const academicYearStart = date.getMonth() >= 5 ? date.getFullYear() : date.getFullYear() - 1;
  const yearOfStudy = academicYearStart - batch + 1;
  if (yearOfStudy > 4) return null;
  return Math.max(1, yearOfStudy);
}

// Map row headers to canonical column names
function mapRow(rawRow, type, columnMap) {
  const mapping = columnMap[type];
  if (!mapping) return rawRow;

  const standard = {};
  for (const [canonicalKey, aliases] of Object.entries(mapping)) {
    for (const alias of aliases) {
      const cleanAlias = alias.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (rawRow[cleanAlias] !== undefined && rawRow[cleanAlias] !== '') {
        standard[canonicalKey] = rawRow[cleanAlias];
        break;
      }
    }
    if (standard[canonicalKey] === undefined && rawRow[canonicalKey] !== undefined) {
      standard[canonicalKey] = rawRow[canonicalKey];
    }
  }
  return standard;
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');

  let filePath = '';
  let inferredType = '';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file' && args[i + 1]) {
      filePath = args[i + 1];
      i++;
    } else if (args[i] === '--type' && args[i + 1]) {
      inferredType = args[i + 1];
      i++;
    } else if (!args[i].startsWith('--') && !filePath) {
      filePath = args[i];
    }
  }

  if (!filePath) {
    console.error('Usage: node scripts/import_csv.mjs --file <path-to-csv> [--type faculty|students|responsibilities] [--dry-run]');
    process.exit(1);
  }

  const resolvedPath = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`Error: File not found at ${resolvedPath}`);
    process.exit(1);
  }

  // Determine type from filename if not specified
  if (!inferredType) {
    const base = path.basename(filePath).toLowerCase();
    if (base.includes('faculty') || base.includes('staff')) inferredType = 'faculty';
    else if (base.includes('student')) inferredType = 'students';
    else if (base.includes('responsibilit') || base.includes('incharge') || base.includes('in-charge')) inferredType = 'responsibilities';
    else {
      console.error(`Could not infer import type from filename "${base}". Specify --type faculty|students|responsibilities.`);
      process.exit(1);
    }
  }

  console.log(`\n======================================================`);
  console.log(` CAMPUS CONNECT BATCH CSV IMPORTER`);
  console.log(` Target File: ${filePath}`);
  console.log(` Import Type: ${inferredType}`);
  console.log(` Dry Run:     ${isDryRun ? 'YES (No changes will be written)' : 'NO (Live Execution)'}`);
  console.log(`======================================================\n`);

  const rawUrl = process.env.SUPABASE_URL || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
  const serviceKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (!isDryRun && (!supabaseUrl || !serviceKey)) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in your environment.');
    console.error('Example (PowerShell):');
    console.error('  $env:SUPABASE_URL="https://xyz.supabase.co"');
    console.error('  $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."');
    console.error('  node scripts/import_csv.mjs --file data/faculty.csv\n');
    process.exit(1);
  }

  // Load column mapping
  const mapPath = path.resolve(ROOT_DIR, 'data/column_map.json');
  let columnMap = {};
  if (fs.existsSync(mapPath)) {
    try {
      columnMap = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    } catch (e) {
      console.warn(`Warning: Could not parse ${mapPath}: ${e.message}`);
    }
  }

  const fileContent = fs.readFileSync(resolvedPath, 'utf8');
  const rows = parseCSV(fileContent);

  if (rows.length === 0) {
    console.log('No data rows found in CSV. (Ensure headers are followed by data)');
    process.exit(0);
  }

  console.log(`Found ${rows.length} rows to process.`);

  let createClient;
  let supabase = null;
  const authUsersByEmail = new Map();
  if (!isDryRun) {
    createClient = await loadSupabase();
    supabase = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Paginate through all auth users so >50 accounts are never missed
    let page = 1;
    while (true) {
      const { data: userList, error: listErr } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
      if (listErr) throw listErr;
      const batch = userList?.users || [];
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
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
    if (!fs.existsSync(credPath)) {
      fs.writeFileSync(credPath, 'email,role,generated_password,display_name,entity_id,created_at\n', 'utf8');
    }
  }

  const stats = { created: 0, updated: 0, skipped: 0, errors: 0 };
  const errorDetails = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const raw = rows[idx];
    const data = mapRow(raw, inferredType, columnMap);
    const rowNum = idx + 2; // header is row 1

    try {
      if (inferredType === 'faculty') {
        if (!data.full_name || !data.email) {
          throw new Error('Missing required full_name or email');
        }
        const facultyId = data.faculty_id || `FAC_${idx + 1}`;
        const email = data.email.trim().toLowerCase();

        if (isDryRun) {
          console.log(`[DRY-RUN] Row ${rowNum}: Valid faculty record for ${data.full_name} (${email})`);
          stats.created++;
          continue;
        }

        // 1. Check existing Auth user or create
        let userId = null;
        let password = null;
        const existingAuth = authUsersByEmail.get(email);

        if (existingAuth) {
          userId = existingAuth.id;
        } else {
          password = generateSecurePassword();
          const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { role: 'faculty', display_name: data.full_name },
          });
          if (createErr) throw createErr;
          userId = newUser.user.id;
          authUsersByEmail.set(email, newUser.user);

          // Record generated credentials
          fs.appendFileSync(
            credPath,
            `"${email}","faculty","${password}","${data.full_name.replace(/"/g, '""')}","${facultyId}","${new Date().toISOString()}"\n`
          );
        }

        // 2. Upsert public.profiles
        await supabase.from('profiles').upsert({
          id: userId,
          email,
          role: 'faculty',
          display_name: data.full_name,
          is_active: true,
        });

        // 3. Upsert faculty_profiles (never silently repoint an existing user_id)
        const { data: existingFac } = await supabase
          .from('faculty_profiles')
          .select('id, user_id')
          .eq('faculty_id', facultyId)
          .maybeSingle();

        if (existingFac) {
          if (existingFac.user_id && existingFac.user_id !== userId) {
            throw new Error(`Refusing to overwrite user_id on faculty_profiles ${facultyId}`);
          }
          await supabase.from('faculty_profiles').update({
            full_name: data.full_name,
            designation: data.designation || null,
            email,
            phone: data.phone || null,
            cabin: data.cabin || null,
            office_hours: data.office_hours || null,
            user_id: existingFac.user_id || userId,
            is_active: true,
          }).eq('id', existingFac.id);
          stats.updated++;
        } else {
          await supabase.from('faculty_profiles').insert({
            faculty_id: facultyId,
            user_id: userId,
            full_name: data.full_name,
            designation: data.designation || null,
            email,
            phone: data.phone || null,
            cabin: data.cabin || null,
            office_hours: data.office_hours || null,
            is_active: true,
          });
          stats.created++;
        }
      } else if (inferredType === 'students') {
        const regNo = (data.register_number || data.student_id || '').trim();
        const fullName = (data.full_name || data.name || '').trim();
        if (!fullName) {
          throw new Error('Missing required student name');
        }
        if (!regNo && !data.email) {
          throw new Error('Missing required register_number or email');
        }
        const studentId = regNo || data.student_id || `STU_${idx + 1}`;
        const email = data.email ? data.email.trim().toLowerCase() : `${regNo.toLowerCase()}@kare.ac.in`;
        const rawClassCode = (data.class_code || data.section || '').trim().toUpperCase();
        const classCode = rawClassCode || null;
        const section = (data.section || '').trim().toUpperCase() || classCode || null;
        const batch = extractBatchFromClassCode(classCode);
        const fallbackYear = data.year ? parseInt(data.year, 10) : null;
        // Always ignore optional CSV year column when class_code has a parseable batch prefix
        const year = batch
          ? calculateYearFromBatch(batch)
          : (fallbackYear !== null && !Number.isNaN(fallbackYear) ? fallbackYear : null);

        if (isDryRun) {
          console.log(`[DRY-RUN] Row ${rowNum}: Valid student record for ${fullName} (${regNo || email}, Batch ${batch || '—'}, Year ${year || '—'}, Class ${classCode || '—'})`);
          stats.created++;
          continue;
        }

        // 1. Check or create Auth user
        let userId = null;
        let password = null;
        const existingAuth = authUsersByEmail.get(email);

        if (existingAuth) {
          userId = existingAuth.id;
        } else {
          password = regNo || generateSecurePassword();
          const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { role: 'student', display_name: fullName, register_number: regNo },
          });
          if (createErr) throw createErr;
          userId = newUser.user.id;
          authUsersByEmail.set(email, newUser.user);

          fs.appendFileSync(
            credPath,
            `"${email}","student","${password}","${fullName.replace(/"/g, '""')}","${studentId}","${new Date().toISOString()}"\n`
          );
        }

        // 2. Upsert profile
        await supabase.from('profiles').upsert({
          id: userId,
          email,
          role: 'student',
          display_name: fullName,
          is_active: true,
        });

        // 3. Upsert student_profile
        const { data: existingStu } = await supabase
          .from('student_profiles')
          .select('id')
          .or(`user_id.eq.${userId},student_id.eq.${studentId},register_number.eq.${studentId}`)
          .maybeSingle();

        if (existingStu) {
          await supabase.from('student_profiles').update({
            student_id: studentId,
            register_number: regNo || studentId,
            year: year !== null && !Number.isNaN(year) ? year : null,
            section,
            class_code: classCode,
          }).eq('id', existingStu.id);
          stats.updated++;
        } else {
          await supabase.from('student_profiles').insert({
            user_id: userId,
            student_id: studentId,
            register_number: regNo || studentId,
            year: year !== null && !Number.isNaN(year) ? year : null,
            section,
            class_code: classCode,
          });
          stats.created++;
        }
      } else if (inferredType === 'responsibilities') {
        if (!data.name) throw new Error('Missing required responsibility name');
        const yearScope = data.year_scope ? parseInt(data.year_scope, 10) : null;
        const isYearCoord = String(data.is_year_coordinator).toLowerCase() === 'true' || String(data.is_year_coordinator) === '1';

        if (isDryRun) {
          console.log(`[DRY-RUN] Row ${rowNum}: Valid responsibility "${data.name}" (Coordinator: ${isYearCoord})`);
          stats.created++;
          continue;
        }

        let respId = null;
        const { data: existingResp } = await supabase
          .from('responsibilities')
          .select('id')
          .eq('name', data.name)
          .maybeSingle();

        if (existingResp) {
          respId = existingResp.id;
          await supabase.from('responsibilities').update({
            description: data.description || null,
            year_scope: !isNaN(yearScope) ? yearScope : null,
            is_year_coordinator: isYearCoord,
            is_active: true,
          }).eq('id', respId);
          stats.updated++;
        } else {
          const { data: newResp, error: rErr } = await supabase.from('responsibilities').insert({
            name: data.name,
            description: data.description || null,
            year_scope: !isNaN(yearScope) ? yearScope : null,
            is_year_coordinator: isYearCoord,
            is_active: true,
          }).select().single();
          if (rErr) throw rErr;
          respId = newResp.id;
          stats.created++;
        }

        // Link faculty if provided
        if (data.faculty_id && respId) {
          const { data: fac } = await supabase
            .from('faculty_profiles')
            .select('id')
            .eq('faculty_id', data.faculty_id)
            .maybeSingle();

          if (fac) {
            await supabase.from('faculty_responsibilities').upsert({
              faculty_id: fac.id,
              responsibility_id: respId,
            });
          }
        }
      }
    } catch (err) {
      stats.errors++;
      errorDetails.push(`Row ${rowNum}: ${err.message}`);
    }
  }

  console.log(`\n======================================================`);
  console.log(` IMPORT SUMMARY`);
  console.log(` Created: ${stats.created}`);
  console.log(` Updated: ${stats.updated}`);
  console.log(` Skipped: ${stats.skipped}`);
  console.log(` Errors:  ${stats.errors}`);
  if (errorDetails.length > 0) {
    console.log(`\n Error Details:`);
    errorDetails.forEach((e) => console.log(`  - ${e}`));
  }
  if (!isDryRun && (stats.created > 0 || stats.updated > 0)) {
    console.log(`\n Note: Generated credentials saved to ${credPath}`);
  }
  console.log(`======================================================\n`);
}

main().catch((err) => {
  console.error('Fatal error during import:', err);
  process.exit(1);
});
