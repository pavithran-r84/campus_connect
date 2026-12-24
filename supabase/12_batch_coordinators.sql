-- ====================================================================
-- CAMPUS CONNECT MIGRATION 12: BATCH COORDINATORS & HOD TWO-STATE AVAILABILITY
-- File: supabase/12_batch_coordinators.sql
-- Run as: postgres in Supabase SQL Editor
-- Safe to run multiple times (Idempotent)
-- ====================================================================

-- 1. DROP OLD YEAR_SCOPE (1..4) CHECK CONSTRAINT AND UNIQUE INDEX
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.responsibilities'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%year_scope%'
  LOOP
    EXECUTE format('ALTER TABLE public.responsibilities DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

DROP INDEX IF EXISTS public.idx_unique_active_year_coordinator;

-- 2. BACKFILL EXISTING YEAR (1..4) RESPONSIBILITIES TO ADMISSION BATCH (e.g. 2024)
-- Infers batch from student_profiles.class_code leading 2 digits where possible;
-- otherwise clears old 1..4 year_scope (and deactivates unmapped year coordinators)
-- so admin/HOD can assign coordinators per batch.
DO $$
DECLARE
  r record;
  v_batch integer;
BEGIN
  FOR r IN
    SELECT id, year_scope, is_year_coordinator, is_active
    FROM public.responsibilities
    WHERE year_scope IS NOT NULL AND year_scope BETWEEN 1 AND 4
  LOOP
    SELECT (2000 + substring(sp.class_code FROM '^[0-9]{2}')::integer)
    INTO v_batch
    FROM public.student_profiles sp
    WHERE sp.year = r.year_scope
      AND sp.class_code ~ '^[0-9]{2}'
    GROUP BY 1
    ORDER BY count(*) DESC, 1 DESC
    LIMIT 1;

    IF v_batch IS NOT NULL AND v_batch BETWEEN 2000 AND 2100 AND NOT EXISTS (
      SELECT 1
      FROM public.responsibilities other
      WHERE other.id <> r.id
        AND other.is_year_coordinator = true
        AND other.is_active = true
        AND other.year_scope = v_batch
    ) THEN
      UPDATE public.responsibilities
      SET
        year_scope = v_batch,
        name = CASE WHEN r.is_year_coordinator THEN v_batch::text || ' Batch Coordinator' ELSE name END,
        role_name = CASE WHEN r.is_year_coordinator THEN v_batch::text || ' Batch Coordinator' ELSE role_name END,
        description = CASE
          WHEN r.is_year_coordinator THEN 'Coordinates academic operations and student support for ' || v_batch::text || ' Batch CSE.'
          ELSE description
        END
      WHERE id = r.id;
    ELSE
      UPDATE public.responsibilities
      SET
        year_scope = NULL,
        is_active = CASE WHEN r.is_year_coordinator THEN false ELSE is_active END
      WHERE id = r.id;
    END IF;
  END LOOP;
END $$;

-- 3. ADD BATCH CHECK CONSTRAINT, COLUMN COMMENT, AND UNIQUE ACTIVE BATCH INDEX
ALTER TABLE public.responsibilities
  DROP CONSTRAINT IF EXISTS responsibilities_year_scope_check;

ALTER TABLE public.responsibilities
  ADD CONSTRAINT responsibilities_year_scope_check
  CHECK (year_scope IS NULL OR year_scope BETWEEN 2000 AND 2100);

COMMENT ON COLUMN public.responsibilities.year_scope IS
  'Admission batch year (e.g. 2024, 2025), relabelled from academic year scope (1-4).';

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_batch_coordinator
  ON public.responsibilities (year_scope)
  WHERE is_year_coordinator = true AND is_active = true AND year_scope IS NOT NULL;

-- 4. ALLOW 'Not in cabin' IN AVAILABILITY_UPDATES AND CLEAN LEGACY HOD STATES
ALTER TABLE public.availability_updates
  DROP CONSTRAINT IF EXISTS availability_updates_status_check;

ALTER TABLE public.availability_updates
  ADD CONSTRAINT availability_updates_status_check
  CHECK (status IN ('available', 'busy', 'away', 'open', 'Open', 'Busy', 'In cabin', 'Not in cabin', 'Not reported'));

-- Remove non-(In cabin / Not in cabin) statuses from HOD's own records only;
-- regular faculty Open/Busy/Not reported records remain unchanged.
DELETE FROM public.availability_updates au
USING public.faculty_profiles fp
LEFT JOIN public.profiles p ON p.id = fp.user_id
WHERE au.faculty_id = fp.id
  AND (
    fp.faculty_alias = 'faculty2'
    OR fp.designation ILIKE '%head of department%'
    OR p.role = 'hod'
  )
  AND au.status NOT IN ('In cabin', 'Not in cabin');
