# Campus Connect

Campus Connect is a centralized college assistant and departmental information portal for the **Computer Science & Engineering (CSE) Department** at **KARE**. It provides role-protected access to verified faculty directories, departmental responsibilities, official services and procedures, document archives, class schedules, and real-time reported faculty availability.

---

## 🏛️ System Architecture

- **Frontend:** React 18, Vite, TypeScript, React Router 6. Clean, responsive academic UI preserving institutional styling without third-party design bloat.
- **Backend & Database:** Supabase (PostgreSQL 15+) with Row Level Security (RLS), GoTrue Auth, and Storage buckets (`documents`, `timetables`).
- **Client Data Layer:** Queries Supabase directly using `@supabase/supabase-js` via the public anonymous key under RLS enforcement.

---

## 📜 Project History

- **Version 1:** Local PostgreSQL + FastAPI with custom JWT auth, and SQL scripts that wrote directly to `auth.users` (archived in `backend/_deprecated/` and `supabase/_deprecated/`). Not used by the running app. Do not run these files.
- **Version 2 (Current):** Supabase Auth + Row-Level Security (RLS), React frontend talking directly to Supabase via `@supabase/supabase-js`, plus a lightweight stateless FastAPI service that only parses timetable PDFs.
- **Reason for the Change:** Authentication and database integration in version 1 were unreliable.
- **Note on SQL structure:** supabase/01 to 09 is the current setup; supabase/migrations is the earlier version.

---

## 🚦 Status

- **Done:** Supabase auth with 4 roles, RLS, role-based tabs, timetable PDF parser (64 pages, aliases only), HOD privacy rule.
- **In Progress:** Loading demo data, admin timetable upload and review screen, AI assistant.
- **Note:** The parser tests need the timetable PDF, which is not in the repo because it contains real names.

---

## 📋 Prerequisites

- **Node.js:** 18 or newer (Node 20+ recommended)
- **Package Manager:** npm (bundled with Node)
- **Supabase Account:** A Supabase project (Free or Pro tier) at [supabase.com](https://supabase.com)

---

## 🚀 Setup Guide

### Step 1: Database Setup (Supabase SQL Editor)

Open your Supabase Project Dashboard, navigate to the **SQL Editor**, and confirm the query role is set to **`postgres`** (the default admin role).

Run the following SQL migrations in `supabase/` sequentially (each is completely isolated, idempotent, and safe to re-run):

1. **`supabase/01_tables.sql`**  
   Creates all 12 core departmental tables (`profiles`, `student_profiles`, `faculty_profiles`, `responsibilities`, `faculty_responsibilities`, `services`, `documents`, `document_pages`, `timetable_uploads`, `timetable_entries`, `availability_updates`, `audit_logs`) and indexes.

2. **`supabase/02_functions.sql`**  
   Deploys `SECURITY DEFINER` helper functions (`public.current_role_name()`, `public.is_admin()`, `public.is_management()`, `public.is_faculty()`) with `SET search_path = public` to prevent RLS recursion.

3. **`supabase/03_rls.sql`**  
   Enforces Row Level Security (RLS) across all public tables. Every authenticated user can read their own profile row (`id = auth.uid()`) directly.

4. **`supabase/04_storage.sql`**  
   Provisions private storage buckets (`documents` and `timetables`) along with file upload, download, and delete policies for authorized roles.

5. **`supabase/05_auth_trigger.sql`**  
   Installs the `handle_new_user()` trigger on `auth.users` to automatically provision a `public.profiles` row defaulting to role `student` and `is_active = true`. Roles are never self-selected.

---

### Step 2: User Provisioning (Supabase Dashboard)

Users must be created through the Supabase Dashboard (or Supabase Admin API).

1. In the Supabase Dashboard, go to **Authentication** $\rightarrow$ **Users**.
2. Click **Add user** $\rightarrow$ **Create user**.
3. Enter the user credentials:
   - **Email:** e.g., `admin@kare.ac.in`
   - **Password:** e.g., `REDACTED` (or your chosen secure password)
   - **Auto Confirm User:** **CHECKED / YES** (ensures immediate active login state)
4. Click **Create user**.

#### Promote User to Administrator
Return to the **SQL Editor**, open **`supabase/06_make_admin.sql`**, edit the email address to match your created admin user, and click **Run**:

```sql
INSERT INTO public.profiles (id, email, display_name, role, is_active)
SELECT 
  id, 
  lower(email), 
  'Campus Administrator', 
  'admin', 
  true
FROM auth.users
WHERE lower(email) = lower('admin@kare.ac.in')
ON CONFLICT (id) DO UPDATE
SET role = 'admin',
    is_active = true,
    display_name = 'Campus Administrator',
    updated_at = now();
```

---

### Step 3: Verification

In the Supabase SQL Editor, run **`supabase/07_verify.sql`**.  
This query outputs:
- All deployed public tables.
- Active Row Level Security (RLS) policies.
- Custom functions in the `public` schema.
- Active triggers on `auth.users`.
- Registered profiles in `public.profiles` confirming roles and active status.

---

### Step 4: Frontend Configuration & Startup

1. Open a terminal in the `frontend` directory:
   ```bash
   cd frontend
   ```

2. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*

3. Edit `frontend/.env` and enter your Supabase project credentials:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-publishable-key>
   ```

4. Install dependencies:
   ```bash
   npm install
   ```

5. Run unit tests to verify API & auth layer:
   ```bash
   npm test
   ```

6. Build for production:
   ```bash
   npm run build
   ```

7. Start the local development server:
   ```bash
   npm run dev
   ```
   The application will start on `http://localhost:5173`.

---

## 👥 Role Permissions Overview

| Role | Permissions & Access |
|---|---|
| **Student** | Read-only access to faculty directory, cabin locations, appointed coordinators, department services & procedures, official forms & documents, published class timetables, and grounded campus search. |
| **Faculty** | All student discovery features, plus self-service status reporting on `/app/timetable` (publish temporary availability notice: `Available`, `Busy`, `Away` with expiration up to 7 days). |
| **HOD / Dean** | Supervisory authority: create and reassign departmental responsibilities to faculty coordinators, inspect uploaded timetable versions, and submit availability updates for any faculty member. |
| **Administrator** | Full governance: account creation and activation toggling (`/app/admin`), faculty management, service guides, official PDF document uploading & archiving, and timetable upload, OCR review, and publication. |

---

## 📁 Repository Structure

```text
├── .gitignore                      # Excludes node_modules, dist, .env, *.log, caches
├── README.md                       # Complete project documentation and setup instructions
├── frontend/
│   ├── .env.example                # Clean template with empty VITE_SUPABASE_URL and key
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── vitest.config.ts
│   └── src/
│       ├── App.tsx                 # Main application routes, shell layout, and pages
│       ├── api.ts                  # Direct Supabase data client & authentication handling
│       ├── supabase.ts             # Supabase client initialization (anon key only)
│       ├── styles.css              # Institutional layout styling & design system
│       └── campus.css              # Campus Connect component styling
└── supabase/
    ├── 01_tables.sql               # Tables, enums, and indexes
    ├── 02_functions.sql            # SECURITY DEFINER role check functions
    ├── 03_rls.sql                  # Row Level Security policies
    ├── 04_storage.sql              # Storage buckets & file policies
    ├── 05_auth_trigger.sql         # New user auto-provisioning trigger
    ├── 06_make_admin.sql           # Template query to promote user to administrator
    ├── 07_verify.sql               # Verification queries for deployment inspection
    ├── migrations/                 # Version-tracked migration history
    └── _deprecated/                # Deprecated scripts containing direct auth writes
```
