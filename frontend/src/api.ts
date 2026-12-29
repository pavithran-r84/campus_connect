import { supabase, UserRole } from './supabase';
import {
  calculateYearFromBatch,
  extractBatchFromClassCode,
  formatBatchWithYear,
  formatOrdinalYear,
  getAcademicYearLabel,
  isBatchGraduated,
  parseBatchScope,
} from './batchUtils';
import {
  DAYS_OF_WEEK,
  PERIOD_SLOTS,
  SCHEDULE_DAYS,
  getDayName,
  getPeriodSlot,
} from './scheduleConfig';

export { DAYS_OF_WEEK, PERIOD_SLOTS, SCHEDULE_DAYS };

const TIMETABLE_PARSER_URL = (
  import.meta.env.VITE_TIMETABLE_PARSER_URL || 'http://127.0.0.1:8000'
).replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface User {
  id: string;
  email: string;
  role: UserRole;
  display_name: string;
  last_password_changed_at?: string | null;
}

export interface RecordItem {
  id?: string | number;
  [key: string]: unknown;
}

/**
 * Resolves a login identifier (full email or bare username/register number)
 * using the single unified @kare.ac.in institutional domain.
 */
export function resolveLoginEmail(rawInput: string): { email: string } | { error: string } {
  const trimmed = rawInput.trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed)) {
    return { error: 'Please enter a valid email address or username.' };
  }

  if (trimmed.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return { error: 'Please enter a valid email address.' };
    }
    return { email: trimmed };
  }

  return { email: `${trimmed}@kare.ac.in` };
}

/**
 * Maps Supabase login errors cleanly into network, confirmation, rate-limit,
 * or standard anti-enumeration invalid-credential messages.
 */
export function formatLoginError(err: unknown): { message: string; status: number } {
  if (err instanceof ApiError) {
    return { message: err.message, status: err.status };
  }

  const obj = (err && typeof err === 'object' ? err : {}) as {
    message?: unknown;
    code?: unknown;
    status?: unknown;
    name?: unknown;
  };
  const msg = typeof obj.message === 'string' ? obj.message.trim() : (err instanceof Error ? err.message : '');
  const code = typeof obj.code === 'string' ? obj.code : '';
  const status = typeof obj.status === 'number' ? obj.status : 0;
  const name = typeof obj.name === 'string' ? obj.name : '';

  if (
    name === 'AuthRetryableFetchError'
    || status === 0
    || /failed to fetch|networkerror|network request failed|load failed|fetch failed|enotfound|econnrefused|etimedout|timeout/i.test(msg)
  ) {
    return {
      message: 'Network error: unable to reach the authentication server. Check your connection and try again.',
      status: 503,
    };
  }

  if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) {
    return {
      message: 'Your email address is not confirmed yet. Please confirm your email or contact an administrator.',
      status: 401,
    };
  }

  if (status === 429 || code === 'over_request_rate_limit' || /rate limit|too many requests/i.test(msg)) {
    return {
      message: 'Too many sign-in attempts. Please wait a moment and try again.',
      status: 429,
    };
  }

  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) {
    // Keep Supabase's standard wording so unknown-email vs wrong-password is not leaked
    return { message: 'Invalid login credentials', status: 401 };
  }

  return {
    message: msg || 'Unable to sign in.',
    status: status >= 400 ? status : 401,
  };
}

export function recordsFrom(value: unknown): RecordItem[] {
  if (Array.isArray(value)) return value as RecordItem[];
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['items', 'results', 'data', 'faculty', 'responsibilities', 'services', 'documents', 'procedures', 'notifications']) {
      if (Array.isArray(record[key])) return record[key] as RecordItem[];
    }
  }
  return [];
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function recordTitle(record: RecordItem): string {
  for (const key of ['display_name', 'name', 'title', 'full_name', 'email', 'filename', 'original_filename']) {
    if (typeof record[key] === 'string' && record[key]) return record[key] as string;
  }
  return record.id !== undefined ? `Record ${record.id}` : 'Untitled record';
}

function normalizeAvailabilityStatus(raw: unknown): string {
  if (raw === 'open' || raw === 'Open') return 'Open';
  if (raw === 'busy' || raw === 'Busy') return 'Busy';
  return typeof raw === 'string' && raw ? raw : 'Not reported';
}

function buildFreePeriods(
  taughtSlots: Set<string>,
  availList: RecordItem[],
  nowIso: string,
) {
  const freePeriods = [];
  for (const dayCfg of SCHEDULE_DAYS) {
    for (const slotInfo of PERIOD_SLOTS) {
      const key = `${dayCfg.day_of_week}_${slotInfo.period}`;
      if (!taughtSlots.has(key)) {
        const update = availList.find((a) => {
          if (a.day_of_week === dayCfg.day_of_week && a.period_number === slotInfo.period) return true;
          if (
            (a.day_of_week === null || a.day_of_week === undefined)
            && (a.period_number === null || a.period_number === undefined)
            && a.starts_at && a.expires_at
            && String(a.starts_at) <= nowIso && String(a.expires_at) > nowIso
          ) return true;
          return false;
        });

        freePeriods.push({
          day: dayCfg.name,
          day_of_week: dayCfg.day_of_week,
          period: slotInfo.period,
          time: slotInfo.timeRange,
          status: update ? normalizeAvailabilityStatus(update.status) : 'Not reported',
          note: update ? String(update.note || update.message || '') : '',
        });
      }
    }
  }
  return freePeriods;
}

function isHodFaculty(fac: RecordItem | null | undefined): boolean {
  if (!fac) return false;
  const alias = String(fac.faculty_alias || '').trim().toLowerCase();
  const desig = String(fac.designation || '').trim().toLowerCase();
  return alias === 'faculty2' || desig.includes('head') || desig.includes('hod');
}

async function enrichFacultyWithFreePeriods(
  facultyIds: string[],
  nowIso: string,
): Promise<Map<string, ReturnType<typeof buildFreePeriods>>> {
  const uniqueIds = Array.from(new Set(facultyIds.filter(Boolean)));
  const result = new Map<string, ReturnType<typeof buildFreePeriods>>();
  if (uniqueIds.length === 0) return result;

  const [taughtRes, availRes] = await Promise.all([
    supabase
      .from('student_timetable_view')
      .select('faculty_id, day_of_week, period_number')
      .in('faculty_id', uniqueIds),
    supabase
      .from('availability_updates')
      .select('*')
      .in('faculty_id', uniqueIds)
      .order('created_at', { ascending: false }),
  ]);

  const taughtByFac = new Map<string, Set<string>>();
  (taughtRes.data || []).forEach((e) => {
    const fId = String(e.faculty_id || '');
    if (!fId || !e.period_number) return;
    if (!taughtByFac.has(fId)) taughtByFac.set(fId, new Set<string>());
    taughtByFac.get(fId)!.add(`${e.day_of_week}_${e.period_number}`);
  });

  const availByFac = new Map<string, RecordItem[]>();
  (availRes.data || []).forEach((a) => {
    const fId = String(a.faculty_id || '');
    if (!fId) return;
    if (!availByFac.has(fId)) availByFac.set(fId, []);
    availByFac.get(fId)!.push(a as RecordItem);
  });

  for (const fId of uniqueIds) {
    const taughtSlots = taughtByFac.get(fId) || new Set<string>();
    const availList = availByFac.get(fId) || [];
    result.set(fId, buildFreePeriods(taughtSlots, availList, nowIso));
  }

  return result;
}

const RAG_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'about', 'can', 'could', 'do', 'does', 'dr',
  'find', 'for', 'from', 'get', 'give', 'have', 'how', 'i', 'in', 'info', 'information',
  'is', 'it', 'me', 'mr', 'mrs', 'ms', 'my', 'need', 'of', 'on', 'or', 'please', 'prof',
  'regarding', 'that', 'the', 'their', 'there', 'these', 'this', 'those', 'to', 'what',
  'when', 'where', 'which', 'who', 'whom', 'will', 'with', 'would', 'you', 'your',
]);

const RAG_GENERIC_INTENT_WORDS = new Set([
  'all', 'apply', 'available', 'availability', 'batch', 'cabin', 'cabins', 'charge',
  'class', 'classes', 'contact', 'contacts', 'coordinator', 'coordinators', 'course',
  'courses', 'day1', 'day2', 'day3', 'day4', 'day5', 'detail', 'details', 'doc', 'docs',
  'document', 'documents', 'download', 'faculty', 'file', 'files', 'form', 'forms',
  'free', 'friday', 'hod', 'incharge', 'incharges', 'list', 'meet', 'monday', 'office',
  'period', 'periods', 'preiod', 'preiods', 'pdf', 'procedure', 'procedures', 'process',
  'professor', 'responsibility', 'responsibilities', 'room', 'schedule', 'show', 'staff',
  'status', 'step', 'steps', 'subject', 'subjects', 'teacher', 'teachers', 'teaches',
  'template', 'thursday', 'timetable', 'tuesday', 'wednesday', 'workflow', 'advisor',
]);

const RAG_ENTITY_SYNONYMS: Record<string, string[]> = {
  bonafide: ['bonafide', 'certificate'],
  od: ['od', 'duty', 'permission'],
  leave: ['leave', 'permission', 'absence'],
  advisor: ['coordinator'],
};

function escapeRagRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeRagHaystack(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasRagWord(hayNorm: string, tok: string): boolean {
  if (!hayNorm || !tok) return false;
  return new RegExp(`(?:^| )${escapeRagRegex(tok)}(?: |$)`, 'i').test(hayNorm);
}

const RAG_CANONICAL_KEYWORDS = [
  'advisor', 'availability', 'available', 'batch', 'cabin', 'cabins', 'certificate',
  'certificates', 'class', 'contact', 'contacts', 'coordinator', 'coordinators',
  'department', 'details', 'document', 'documents', 'download', 'faculty', 'form',
  'forms', 'friday', 'incharge', 'incharges', 'monday', 'office', 'period', 'periods',
  'procedure', 'procedures', 'professor', 'schedule', 'teacher', 'teachers', 'thursday',
  'timetable', 'tuesday', 'wednesday',
] as const;

const RAG_CANONICAL_SET = new Set<string>(RAG_CANONICAL_KEYWORDS);

function damerauDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function fuzzyNormalizeKeyword(word: string): string {
  const lower = word.toLowerCase();
  if (lower.length < 5 || /\d/.test(lower) || RAG_CANONICAL_SET.has(lower) || RAG_STOPWORDS.has(lower)) {
    return lower;
  }
  let bestKw = lower;
  let bestDist = Infinity;
  for (const kw of RAG_CANONICAL_KEYWORDS) {
    if (kw[0] !== lower[0] || Math.abs(kw.length - lower.length) > 2) continue;
    const maxAllowed = kw.length >= 8 ? 2 : 1;
    const dist = damerauDistance(lower, kw);
    if (dist <= maxAllowed && dist < bestDist) {
      bestDist = dist;
      bestKw = kw;
    }
  }
  return bestKw;
}

function normalizeRagTypos(raw: string): string {
  return raw
    .replace(/\bfaculty\s+(\d+)\b/gi, 'faculty$1')
    .replace(/\bpreiods?\b/gi, 'period')
    .replace(/\bavaiable\b/gi, 'available')
    .replace(/[a-z0-9]+/gi, (tok) => fuzzyNormalizeKeyword(tok));
}

function resolveRequestedDay(rawLower: string): { day_of_week: number; name: string } | null {
  if (/\bday\s*1\b|\bmonday\b|\bmon\b/i.test(rawLower)) return { day_of_week: 1, name: 'Day1' };
  if (/\bday\s*2\b|\btuesday\b|\btue\b/i.test(rawLower)) return { day_of_week: 2, name: 'Day2' };
  if (/\bday\s*3\b|\bwednesday\b|\bwed\b/i.test(rawLower)) return { day_of_week: 3, name: 'Day3' };
  if (/\bday\s*4\b|\bthursday\b|\bthu\b/i.test(rawLower)) return { day_of_week: 4, name: 'Day4' };
  if (/\bday\s*5\b|\bfriday\b|\bfri\b/i.test(rawLower)) return { day_of_week: 5, name: 'Day5' };
  return null;
}

function formatFreePeriodsGrouped(
  slots: ReturnType<typeof buildFreePeriods>,
  requestedDay: { day_of_week: number; name: string } | null,
): string {
  const filtered = requestedDay
    ? slots.filter((s) => s.day_of_week === requestedDay.day_of_week || s.day === requestedDay.name)
    : slots;
  if (filtered.length === 0) {
    return requestedDay ? `No free periods on ${requestedDay.name}.` : 'No free timetable periods recorded.';
  }

  if (requestedDay) {
    return `${requestedDay.name}: ${filtered
      .map((s) => `P${s.period} (${s.time} · ${s.status}${s.note ? ` — "${s.note}"` : ''})`)
      .join(', ')}`;
  }

  const byDay = new Map<string, ReturnType<typeof buildFreePeriods>>();
  filtered.forEach((s) => {
    const label = s.day || getDayName(s.day_of_week) || 'Day';
    if (!byDay.has(label)) byDay.set(label, []);
    byDay.get(label)!.push(s);
  });

  return Array.from(byDay.entries())
    .map(([dayLabel, daySlots]) => {
      const compact = daySlots
        .map((s) => (s.status === 'Not reported' ? `P${s.period}` : `P${s.period} (${s.status})`))
        .join(', ');
      return `${dayLabel}: ${compact}`;
    })
    .join(' | ');
}

function hasRagToken(hayNorm: string, tok: string): boolean {
  if (!hayNorm || !tok) return false;
  if (tok.length <= 3 || /\d/.test(tok)) return hasRagWord(hayNorm, tok);
  return hayNorm.includes(tok);
}

async function safeRagRows<R = RecordItem>(fetcher: () => PromiseLike<{ data?: unknown[] | null }>): Promise<R[]> {
  try {
    const res = await fetcher();
    return (Array.isArray(res?.data) ? res.data : []) as R[];
  } catch {
    return [];
  }
}

function tokenizeRagEntities(raw: string): {
  entityTokens: string[];
  expandedEntityTokens: string[];
  entityPhrase: string;
} {
  const words = normalizeRagHaystack(raw)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !RAG_STOPWORDS.has(w) && !RAG_GENERIC_INTENT_WORDS.has(w));
  const entityTokens = Array.from(new Set(words));
  const expanded = new Set<string>(entityTokens);
  entityTokens.forEach((tok) => {
    const syns = RAG_ENTITY_SYNONYMS[tok];
    if (syns) syns.forEach((s) => expanded.add(s));
    if (/^\d{2}$/.test(tok)) expanded.add(`20${tok}`);
    if (/^20\d{2}$/.test(tok)) expanded.add(tok.slice(2));
  });
  return {
    entityTokens,
    expandedEntityTokens: Array.from(expanded),
    entityPhrase: entityTokens.join(' '),
  };
}

function hasFuzzyRagToken(hayNorm: string, tok: string): 'exact' | 'fuzzy' | 'none' {
  if (!hayNorm || !tok) return 'none';
  if (hasRagToken(hayNorm, tok)) return 'exact';
  if (tok.length >= 5 && !/\d/.test(tok)) {
    const collapsed = hayNorm.replace(/ /g, '');
    if (collapsed.includes(tok)) return 'exact';
    const hayWords = hayNorm.split(' ');
    for (const hw of hayWords) {
      if (hw.length >= 5 && hw[0] === tok[0] && Math.abs(hw.length - tok.length) <= 1 && damerauDistance(tok, hw) === 1) {
        return 'fuzzy';
      }
    }
  }
  return 'none';
}

function scoreRagFields(
  primaryText: string,
  secondaryText: string,
  entityTokens: string[],
  expandedEntityTokens: string[],
  entityPhrase: string,
): number {
  if (entityTokens.length === 0) return 0;
  const pNorm = normalizeRagHaystack(primaryText);
  const sNorm = normalizeRagHaystack(secondaryText);
  if (!pNorm && !sNorm) return 0;

  let score = 0;
  let primaryHits = 0;
  let secondaryHits = 0;

  const phraseHasDigit = /\d/.test(entityPhrase);
  if (
    entityPhrase.length >= 3 &&
    (phraseHasDigit
      ? hasRagWord(pNorm, entityPhrase)
      : pNorm.includes(entityPhrase) || pNorm.replace(/ /g, '').includes(entityPhrase.replace(/ /g, '')))
  ) {
    score += 40;
  } else if (
    entityPhrase.length >= 4 &&
    (phraseHasDigit ? hasRagWord(sNorm, entityPhrase) : sNorm.includes(entityPhrase))
  ) {
    score += 14;
  }

  for (const tok of entityTokens) {
    const pHit = hasFuzzyRagToken(pNorm, tok);
    if (pHit !== 'none') {
      primaryHits += 1;
      score += (pHit === 'exact' ? 12 : 8) + (hasRagWord(pNorm, tok) ? 4 : 0);
    } else {
      const sHit = hasFuzzyRagToken(sNorm, tok);
      if (sHit !== 'none') {
        secondaryHits += 1;
        score += (sHit === 'exact' ? 3 : 2) + (hasRagWord(sNorm, tok) ? 1 : 0);
      }
    }
  }

  for (const syn of expandedEntityTokens) {
    if (entityTokens.includes(syn)) continue;
    if (hasRagToken(pNorm, syn)) score += 6;
    else if (hasRagToken(sNorm, syn)) score += 2;
  }

  if (entityTokens.length > 0 && primaryHits === entityTokens.length) {
    score += 20;
  }

  if (primaryHits === 0 && secondaryHits === 0 && score === 0) return 0;
  return score;
}

function filterScoredSection<T extends { score: number }>(items: T[], maxItems: number, listMode: boolean): T[] {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  if (listMode) return sorted.slice(0, maxItems);
  const positive = sorted.filter((i) => i.score >= 6);
  if (positive.length === 0) return [];
  const topScore = positive[0].score;
  const cutoff = topScore >= 20 ? Math.max(6, topScore * 0.55) : 6;
  return positive.filter((i) => i.score >= cutoff).slice(0, maxItems);
}

async function runPureRagChat({
  question,
  user,
}: {
  question: string;
  user: User;
}): Promise<{ answer: string; sources: RecordItem[] }> {
  const userName = (user.display_name || '').trim() || 'there';
  const normalizedQuestion = normalizeRagTypos(question);
  const cleanPunct = normalizeRagHaystack(normalizedQuestion);

  const greetingRegex = /^(hi+|hello+|helo+|hey+|hola|namaste|good (morning|afternoon|evening|night)|how are you|whats up|what s up|hi there|hello there|hey there)$/;
  if (greetingRegex.test(cleanPunct)) {
    const roleHints = [
      '• Official procedures (with step-by-step instructions & required documents)',
      '• Department forms & downloadable documents',
      '• Faculty cabins, contacts & free-period availability',
      '• Your class coordinator, batch coordinators & HOD cabin status',
    ];
    return {
      answer: `Hi ${userName}! How can I help you today?\n\nYou can ask me about:\n${roleHints.join('\n')}`,
      sources: [],
    };
  }

  if (/^(thanks|thank you|thank u|thx|ty|ok thanks|cool thanks)$/.test(cleanPunct)) {
    return {
      answer: `You're welcome, ${userName}! Let me know if you need details on any procedure, form, or faculty contact.`,
      sources: [],
    };
  }

  // Evaluate each chat message strictly independently (never mix with previous chat history)
  const { entityTokens, expandedEntityTokens } = tokenizeRagEntities(normalizedQuestion);
  const phraseLower = normalizedQuestion.toLowerCase().trim();
  const qLower = phraseLower;
  const requestedDay = resolveRequestedDay(qLower);

  const wantsClassCoordinator = /\b(my\s+class\s+coordinator|class\s+coordinator|my\s+advisor|class\s+advisor)\b/i.test(qLower);
  const wantsMyContext = /\b(my|mine|me|our)\b/i.test(phraseLower);
  const wantsMyBatch = wantsMyContext && /\bbatch\b/i.test(phraseLower);
  const wantsMyClass = wantsClassCoordinator || (wantsMyContext && /\b(class|section)\b/i.test(phraseLower) && !wantsMyBatch);
  const wantsHodStatus = /\b(hod|head of department)\b/i.test(qLower);
  const wantsProcedures = /\b(procedure|procedures|process|step|steps|apply|workflow)\b/i.test(qLower);
  const wantsForms = /\b(form|forms|document|documents|doc|docs|pdf|template|download)\b/i.test(qLower);
  const wantsInCharges =
    (/\b(incharge|incharges|in-charge|in charge|batch coordinator|batch coordinators|coordinator|coordinators|responsibility|responsibilities)\b/i.test(qLower) &&
      !wantsClassCoordinator) ||
    wantsMyBatch;
  const wantsFaculty = /\b(faculty\d*|teacher|teachers|professor|cabin|cabins|email|phone|contact|hod|head of department)\b/i.test(qLower);
  const wantsAvailability = /\b(free|available|availability|when|meet|slot|schedule|period|periods|today|in cabin)\b/i.test(qLower);

  // Strip 'our' if user asked "our batch" cleanly; browse mode activates for any category query with no entity tokens
  const cleanEntityTokens = entityTokens.filter((t) => t !== 'our');
  const cleanEntityPhrase = cleanEntityTokens.join(' ');
  const hasCategoryBrowseIntent = wantsForms || wantsProcedures || wantsInCharges || wantsFaculty || wantsAvailability;
  const wantsListAll =
    cleanEntityTokens.length === 0 &&
    !wantsMyClass &&
    !wantsMyBatch &&
    !wantsHodStatus &&
    (hasCategoryBrowseIntent || /\b(all|list|what\s+are|show\s+all|available)\b/i.test(phraseLower));

  const hasExplicitCategory =
    wantsMyClass || wantsMyBatch || wantsHodStatus || wantsProcedures || wantsForms || wantsInCharges || wantsFaculty || wantsAvailability;

  const includeProcedures = wantsProcedures || (!hasExplicitCategory && cleanEntityTokens.length > 0);
  const includeForms = wantsForms || (!hasExplicitCategory && cleanEntityTokens.length > 0);
  const includeInCharges = wantsInCharges || (!hasExplicitCategory && cleanEntityTokens.length > 0);
  const includeFaculty =
    wantsHodStatus ||
    (wantsFaculty && !wantsInCharges) ||
    (!hasExplicitCategory && cleanEntityTokens.length > 0) ||
    (wantsAvailability && !wantsInCharges && !wantsProcedures && !wantsForms);

  const [facultyRows, procedureRows, documentRows, respRows, coordRows] = await Promise.all([
    safeRagRows<RecordItem>(() =>
      supabase
        .from('faculty_profiles')
        .select('id, user_id, faculty_id, full_name, designation, cabin, office_hours, email, phone, faculty_alias')
        .eq('is_active', true)
        .limit(200),
    ),
    includeProcedures
      ? safeRagRows<RecordItem>(() =>
          supabase
            .from('procedures')
            .select(`
              id, title, category, description, steps, required_documents,
              responsible_faculty:faculty_profiles(id, full_name, designation, cabin, email)
            `)
            .eq('is_active', true)
            .limit(200),
        )
      : Promise.resolve([]),
    includeForms
      ? safeRagRows<RecordItem>(() =>
          supabase
            .from('documents')
            .select('id, title, category, description, storage_path, original_filename, mime_type')
            .eq('is_active', true)
            .limit(200),
        )
      : Promise.resolve([]),
    includeInCharges
      ? safeRagRows<RecordItem>(() =>
          supabase
            .from('responsibilities')
            .select(`
              id, name, role_name, description, year_scope, is_custom_role,
              assignments:faculty_responsibilities(
                effective_to,
                faculty:faculty_profiles(id, faculty_id, full_name, designation, cabin, email, phone, faculty_alias, is_active)
              )
            `)
            .eq('is_active', true)
            .limit(200),
        )
      : Promise.resolve([]),
    safeRagRows<RecordItem>(() =>
      supabase
        .from('class_coordinators')
        .select(`
          id, class_code,
          faculty:faculty_profiles(id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active)
        `)
        .limit(200),
    ),
  ]);

  const blocks: string[] = [];
  const sources: RecordItem[] = [];
  const seenSources = new Set<string>();
  const addSource = (key: string, src: RecordItem) => {
    if (seenSources.has(key)) return;
    seenSources.add(key);
    sources.push(src);
  };

  // Student personal class / batch context (loads once when asking my class or my batch)
  let studentBatchNumber: number | null = null;
  let studentClassCode = '';
  if (wantsMyClass || wantsMyBatch) {
    const stuRows = await safeRagRows<RecordItem>(() =>
      supabase
        .from('student_profiles')
        .select('id, class_code, section, year, register_number')
        .eq('user_id', user.id)
        .limit(1),
    );
    const stu = stuRows[0];
    studentClassCode = String(stu?.class_code || stu?.section || '').trim();
    if (studentClassCode) {
      const batchInfo = resolveStudentBatchInfo(studentClassCode, typeof stu?.year === 'number' ? stu.year : null);
      studentBatchNumber = batchInfo.batch;

      if (wantsMyClass) {
        const matchCoord = coordRows.find(
          (c) => String(c.class_code || '').trim().toLowerCase() === studentClassCode.toLowerCase(),
        );
        const coordFac = (Array.isArray(matchCoord?.faculty) ? matchCoord?.faculty[0] : matchCoord?.faculty) as RecordItem | undefined;
        if (coordFac && coordFac.is_active !== false) {
          const isHod = isHodFaculty(coordFac);
          blocks.push(
            isHod
              ? `Your Class (${studentClassCode}${batchInfo.batch ? ` · ${batchInfo.batch} Batch · ${batchInfo.year_label}` : ''}) Coordinator: Head of Department (Department Office)`
              : `Your Class (${studentClassCode}${batchInfo.batch ? ` · ${batchInfo.batch} Batch · ${batchInfo.year_label}` : ''}) Coordinator: ${String(coordFac.full_name)} · ${String(coordFac.designation || 'Faculty')}, Cabin: ${String(coordFac.cabin || 'Not recorded')}${coordFac.phone ? `, Phone: ${String(coordFac.phone)}` : ''}${coordFac.email ? `, Email: ${String(coordFac.email)}` : ''}`,
          );
          addSource(`coord-${studentClassCode}`, {
            type: 'faculty',
            id: coordFac.id,
            title: `Class Coordinator (${studentClassCode}): ${String(coordFac.full_name)}`,
          });
        } else {
          blocks.push(
            `Your Class Profile: ${studentClassCode}${batchInfo.batch ? ` (${batchInfo.batch} Batch · ${batchInfo.year_label})` : ''}. No individual Class Coordinator assigned yet.`,
          );
        }

        // Pure student class coordinator lookup: return only their coordinator if no other topic was asked
        const nonCoordTokens = cleanEntityTokens.filter((t) => t !== studentClassCode.toLowerCase());
        if (wantsClassCoordinator && !wantsMyBatch && !wantsHodStatus && !wantsProcedures && !wantsForms && !wantsInCharges && nonCoordTokens.length === 0 && blocks.length > 0) {
          return {
            answer: `Based on verified KARE CSE department records:\n\n${blocks.map((b) => `• ${b}`).join('\n\n')}`,
            sources,
          };
        }
      }
    }
  }

  // Score Procedures (primary = title + category; secondary = description + steps + required_documents + responsible_faculty)
  if (includeProcedures) {
    const scoredProcs = filterScoredSection(
      procedureRows.map((p) => {
        const steps = Array.isArray(p.steps) ? (p.steps as string[]) : [];
        const reqDocs = Array.isArray(p.required_documents) ? (p.required_documents as string[]) : [];
        const rf = (Array.isArray(p.responsible_faculty) ? p.responsible_faculty[0] : p.responsible_faculty) as RecordItem | undefined;
        const primary = `${String(p.title || '')} ${String(p.category || '')}`;
        const secondary = `${String(p.description || '')} ${steps.join(' ')} ${reqDocs.join(' ')} ${String(rf?.full_name || '')}`;
        const score = wantsListAll && wantsProcedures
          ? 10
          : scoreRagFields(primary, secondary, cleanEntityTokens, expandedEntityTokens, cleanEntityPhrase);
        return { p, steps, reqDocs, rf, score };
      }),
      wantsListAll ? 6 : 3,
      wantsListAll && wantsProcedures,
    );

    scoredProcs.forEach(({ p, steps, reqDocs, rf }) => {
      const title = String(p.title || 'Official Procedure');
      const lines = [
        `Official Procedure "${title}" (${String(p.category || 'General')}): ${String(p.description || 'Verified departmental procedure.')}`,
      ];
      if (steps.length > 0) {
        lines.push(`  Steps: ${steps.map((s, idx) => `${idx + 1}. ${String(s)}`).join(' ')}`);
      }
      if (reqDocs.length > 0) {
        lines.push(`  Required Documents: ${reqDocs.map((d) => String(d)).join(', ')}`);
      }
      lines.push(
        rf
          ? `  Who to approach: ${String(rf.full_name)}${rf.designation ? ` (${String(rf.designation)})` : ''} · Cabin: ${String(rf.cabin || 'Not recorded')}${rf.email ? ` · ${String(rf.email)}` : ''}`
          : '  Who to approach: Department Office',
      );
      blocks.push(lines.join('\n'));
      addSource(`proc-${String(p.id || title)}`, {
        type: 'procedure',
        id: p.id,
        title: `Procedure: ${title}`,
        raw_title: title,
        category: p.category,
        description: p.description,
        steps,
        required_documents: reqDocs,
        responsible_faculty: rf || null,
      });
    });
  }

  // Score Forms & Documents
  if (includeForms) {
    const scoredDocs = filterScoredSection(
      documentRows.map((d) => {
        const primary = `${String(d.title || '')} ${String(d.category || '')} ${String(d.original_filename || '')}`;
        const secondary = `${String(d.description || '')}`;
        const score = wantsListAll && wantsForms
          ? 10
          : scoreRagFields(primary, secondary, cleanEntityTokens, expandedEntityTokens, cleanEntityPhrase);
        return { d, score };
      }),
      wantsListAll ? 6 : 3,
      wantsListAll && wantsForms,
    );

    scoredDocs.forEach(({ d }) => {
      const title = String(d.title || 'Department Document');
      const fileLabel = d.original_filename ? ` · File: ${String(d.original_filename)}` : '';
      blocks.push(
        `Form / Document "${title}" (${String(d.category || 'Official Document')}): ${String(d.description || 'Verified CSE downloadable document / form.')}${fileLabel}`,
      );
      addSource(`doc-${String(d.id || title)}`, {
        type: 'document',
        id: d.id,
        title,
        category: d.category,
        description: d.description,
        storage_path: d.storage_path,
        original_filename: d.original_filename,
        mime_type: d.mime_type,
      });
    });
  }

  // Score In-Charge Roles / Batch Coordinators (also resolves "my batch coordinator" via studentBatchNumber)
  if (includeInCharges) {
    const effectiveBatchTokens =
      wantsMyBatch && studentBatchNumber && cleanEntityTokens.length === 0
        ? [String(studentBatchNumber)]
        : cleanEntityTokens;
    const effectiveBatchExpanded =
      wantsMyBatch && studentBatchNumber && cleanEntityTokens.length === 0
        ? [String(studentBatchNumber), String(studentBatchNumber).slice(2)]
        : expandedEntityTokens;
    const effectiveBatchPhrase = effectiveBatchTokens.join(' ');

    const scoredResps = filterScoredSection(
      respRows.map((r) => {
        const roleTitle = String(r.role_name || r.name || '');
        const yearScope = r.year_scope ? String(r.year_scope) : '';
        const activeAssigns = (Array.isArray(r.assignments) ? r.assignments : [])
          .filter((a: RecordItem) => !a.effective_to && a.faculty && (a.faculty as RecordItem).is_active !== false)
          .map((a: RecordItem) => a.faculty as RecordItem);
        const assignedText = activeAssigns
          .map((f) => `${String(f.full_name || '')} ${String(f.full_name || '').replace(/\s+/g, '')} ${String(f.faculty_alias || '')}`)
          .join(' ');
        const primary = `${roleTitle} ${String(r.name || '')} ${yearScope ? `${yearScope} batch` : ''} ${assignedText}`;
        const secondary = `${String(r.description || '')}`;
        let score = wantsListAll && wantsInCharges && !(wantsMyBatch && studentBatchNumber)
          ? 10
          : scoreRagFields(primary, secondary, effectiveBatchTokens, effectiveBatchExpanded, effectiveBatchPhrase);
        if (wantsMyBatch && studentBatchNumber && Number(r.year_scope) === studentBatchNumber) {
          score += 30;
        }
        return { r, roleTitle, yearScope, activeAssigns, score };
      }),
      wantsListAll ? 6 : 3,
      wantsListAll && wantsInCharges && !(wantsMyBatch && studentBatchNumber),
    );

    scoredResps.forEach(({ r, roleTitle, yearScope, activeAssigns }) => {
      const assignedDetails =
        activeAssigns.length > 0
          ? activeAssigns
              .map((f) =>
                isHodFaculty(f)
                  ? `${String(f.full_name || 'Head of Department')} (Head of Department)`
                  : `${String(f.full_name)} (Cabin: ${String(f.cabin || 'Not recorded')}${f.phone ? `, Phone: ${String(f.phone)}` : ''}${f.email ? `, ${String(f.email)}` : ''})`,
              )
              .join('; ')
          : 'Currently unassigned';
      blocks.push(
        `In-Charge Role "${roleTitle}"${yearScope ? ` (${yearScope} Batch)` : ''}: Assigned to ${assignedDetails}${r.description ? ` — ${String(r.description)}` : ''}`,
      );
      addSource(`resp-${String(r.id || roleTitle)}`, { type: 'responsibility', title: roleTitle });
    });
  }

  // Score Faculty (respecting HOD privacy & never revealing handled subjects)
  if (includeFaculty) {
    const scoredFac = filterScoredSection(
      facultyRows.map((f) => {
        const compactName = String(f.full_name || '').replace(/\s+/g, '');
        const primary = `${String(f.full_name || '')} ${compactName} ${String(f.faculty_id || '')} ${String(f.faculty_alias || '')}${isHodFaculty(f) ? ' hod head of department' : ''}`;
        const secondary = `${String(f.designation || '')} ${String(f.cabin || '')} ${String(f.office_hours || '')}`;
        let score = 0;
        if (wantsHodStatus && isHodFaculty(f) && cleanEntityTokens.length === 0) {
          score = 40;
        } else if (wantsListAll && (wantsFaculty || wantsAvailability)) {
          score = isHodFaculty(f) ? 0 : 10;
        } else {
          score = scoreRagFields(primary, secondary, cleanEntityTokens, expandedEntityTokens, cleanEntityPhrase);
          if (wantsHodStatus && isHodFaculty(f)) score += 25;
        }
        return { f, score };
      }),
      wantsListAll ? 6 : 3,
      wantsListAll && (wantsFaculty || wantsAvailability),
    );

    let freePeriodsByFac = new Map<string, ReturnType<typeof buildFreePeriods>>();
    let hodStatusByFac = new Map<string, RecordItem>();
    if (user?.role === 'student' && scoredFac.length > 0) {
      const nonHodMatchedIds = scoredFac
        .filter(({ f }) => !isHodFaculty(f))
        .map(({ f }) => String(f.id || ''))
        .filter(Boolean);
      const hodMatchedIds = scoredFac
        .filter(({ f }) => isHodFaculty(f))
        .map(({ f }) => String(f.id || ''))
        .filter(Boolean);

      const nowIso = new Date().toISOString();
      const [fpMap, hodRes] = await Promise.all([
        wantsAvailability && nonHodMatchedIds.length > 0
          ? enrichFacultyWithFreePeriods(nonHodMatchedIds, nowIso)
          : Promise.resolve(new Map<string, ReturnType<typeof buildFreePeriods>>()),
        hodMatchedIds.length > 0
          ? safeRagRows<RecordItem>(() =>
              supabase
                .from('availability_updates')
                .select('faculty_id, status, note, created_at, expires_at')
                .in('faculty_id', hodMatchedIds)
                .in('status', ['In cabin', 'Not in cabin'])
                .gt('expires_at', nowIso)
                .order('created_at', { ascending: false }),
            )
          : Promise.resolve([]),
      ]);
      freePeriodsByFac = fpMap;
      hodRes.forEach((u) => {
        const fid = String(u.faculty_id || '');
        if (fid && !hodStatusByFac.has(fid)) hodStatusByFac.set(fid, u);
      });
    }

    scoredFac.forEach(({ f }) => {
      const fid = String(f.id || '');
      const isHod = isHodFaculty(f);
      if (isHod) {
        if (user?.role === 'student') {
          const hodUpd = hodStatusByFac.get(fid);
          const hodStatus = hodUpd?.status === 'In cabin' ? 'Available in cabin' : 'Not available in cabin';
          const hodNote = hodUpd?.note ? ` (${String(hodUpd.note)})` : '';
          blocks.push(
            `Faculty ${String(f.full_name || 'Head of Department')}: Designation: Head of Department, Status: ${hodStatus}${hodNote}`,
          );
        } else {
          blocks.push(
            `Faculty ${String(f.full_name || 'Head of Department')}: Designation: Head of Department · Department Leadership`,
          );
        }
      } else {
        const extras = [
          `Designation: ${String(f.designation || 'Faculty')}`,
          `Cabin: ${String(f.cabin || 'Not recorded')}`,
        ];
        if (f.office_hours) extras.push(`Office Hours: ${String(f.office_hours)}`);
        if (f.email) extras.push(`Email: ${String(f.email)}`);
        if (f.phone) extras.push(`Phone: ${String(f.phone)}`);
        if (user?.role === 'student' && wantsAvailability) {
          const fp = freePeriodsByFac.get(fid) || [];
          if (fp.length > 0) {
            extras.push(`Free Periods: ${formatFreePeriodsGrouped(fp, requestedDay)}`);
          }
        }
        blocks.push(`Faculty ${String(f.full_name)}: ${extras.join(', ')}`);
      }
      addSource(`fac-${fid || String(f.full_name)}`, {
        type: 'faculty',
        id: f.id,
        title: `Faculty: ${String(f.full_name || 'Head of Department')}`,
      });
    });
  }

  if (blocks.length > 0) {
    return {
      answer: `Based on verified KARE CSE department records:\n\n${blocks.map((b) => `• ${b}`).join('\n\n')}`,
      sources,
    };
  }

  return {
    answer: `Sorry ${userName}, I couldn't find verified CSE records matching "${question}". Try asking about a particular faculty name, subject, batch/class coordinator, official procedure (like Bonafide or OD), or downloadable form.`,
    sources: [],
  };
}

function generateClientPassword(length = 14): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

interface AuthProvisionInput {
  email: string;
  password: string;
  role: UserRole;
  display_name: string;
  register_number?: string;
  reset_password?: boolean;
  allow_existing?: boolean;
  ignore_existing?: boolean;
}

interface AuthProvisionResult {
  email: string;
  password?: string;
  user_id?: string;
  status: 'created' | 'reused' | 'reset' | 'skipped_existing' | 'error';
  error?: string;
}

async function provisionAuthUsersViaEdge(
  users: AuthProvisionInput[],
  options?: { allowExisting?: boolean; ignoreExisting?: boolean },
): Promise<{
  results: AuthProvisionResult[];
  warning?: string;
}> {
  if (users.length === 0) return { results: [] };
  const payloadUsers = users.map((u) => ({
    ...u,
    allow_existing: u.allow_existing ?? options?.allowExisting ?? false,
    ignore_existing: u.ignore_existing ?? options?.ignoreExisting ?? false,
  }));

  const { data, error, response } = await supabase.functions.invoke('admin-create-users', {
    body: { users: payloadUsers },
  });

  if (error) {
    let detail = error.message;
    const respObj = response || (error as { context?: Response }).context;
    if (respObj && typeof respObj.text === 'function') {
      try {
        const rawText = await respObj.clone().text();
        if (rawText) {
          try {
            const json = JSON.parse(rawText) as { error?: string; results?: AuthProvisionResult[] };
            detail = json.error ? `${json.error} (HTTP ${respObj.status})` : `${rawText} (HTTP ${respObj.status})`;
            if (Array.isArray(json.results) && json.results.length > 0) {
              return { results: json.results, warning: detail };
            }
          } catch {
            detail = `${rawText} (HTTP ${respObj.status})`;
          }
        }
      } catch {
        // Keep original FunctionsError message if body cannot be read
      }
    }
    return {
      results: [],
      warning: `Auth account provisioning failed: ${detail}`,
    };
  }

  const parsed = (data || {}) as { results?: AuthProvisionResult[]; error?: string };
  if (parsed.error) {
    return { results: parsed.results || [], warning: parsed.error };
  }
  return { results: parsed.results || [] };
}

async function syncFacultyActiveStatus(userIds: string[], emails: string[], active: boolean) {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const uniqueEmails = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  if (uniqueIds.length > 0) {
    await supabase.from('faculty_profiles').update({ is_active: active }).in('user_id', uniqueIds);
  }
  if (uniqueEmails.length > 0) {
    await supabase.from('faculty_profiles').update({ is_active: active }).in('email', uniqueEmails);
  }
}

async function setProfilesActiveStatus(
  targetIds: string[],
  active: boolean,
  singleMode: boolean,
): Promise<Array<{ id: string; email?: string | null }>> {
  const uniqueIds = Array.from(new Set(targetIds.map((v) => String(v).trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const updateRes = singleMode
    ? await supabase
        .from('profiles')
        .update({ is_active: active })
        .eq('id', uniqueIds[0])
        .select('id, email')
        .maybeSingle()
    : await supabase
        .from('profiles')
        .update({ is_active: active })
        .in('id', uniqueIds)
        .select('id, email');

  if (!updateRes.error) {
    const rows = singleMode
      ? updateRes.data
        ? [updateRes.data as { id: string; email?: string | null }]
        : []
      : ((updateRes.data || []) as Array<{ id: string; email?: string | null }>);
    if (rows.length > 0) {
      await syncFacultyActiveStatus(
        rows.map((r) => String(r.id)),
        rows.map((r) => String(r.email || '')),
        active,
      );
    }
    return rows;
  }

  // Fallback if Supabase SELECT RLS on profiles blocks UPDATE ... RETURNING when is_active becomes false
  // before migration 21_admin_profiles_select_rls.sql is applied.
  if (/row-level security/i.test(updateRes.error.message)) {
    const { data: existingRows } = await supabase
      .from('profiles')
      .select('id, email')
      .in('id', uniqueIds);
    const matched = (existingRows || []) as Array<{ id: string; email?: string | null }>;
    if (matched.length > 0) {
      const fallbackRes = singleMode
        ? await supabase.from('profiles').update({ is_active: active }).eq('id', uniqueIds[0])
        : await supabase.from('profiles').update({ is_active: active }).in('id', uniqueIds);
      if (fallbackRes.error) {
        throw new ApiError(fallbackRes.error.message, 400);
      }
      await syncFacultyActiveStatus(
        matched.map((r) => String(r.id)),
        matched.map((r) => String(r.email || '')),
        active,
      );
      return matched;
    }
  }

  throw new ApiError(updateRes.error.message, 400);
}

async function deleteUserAccounts(targetIds: string[]): Promise<{
  count: number;
  authDeleted: boolean;
  warning?: string;
}> {
  const uniqueIds = Array.from(new Set(targetIds.map((id) => String(id).trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ApiError('No accounts selected to delete.', 400);
  }

  // Try Edge Function first so Auth user (auth.users) + DB records are deleted atomically
  try {
    const { data, error } = await supabase.functions.invoke('admin-create-users', {
      body: { action: 'delete_users', user_ids: uniqueIds },
    });
    const parsed = (data || {}) as {
      results?: Array<{ user_id: string; status: string; error?: string }>;
      error?: string;
    };
    if (!error && !parsed.error && Array.isArray(parsed.results) && parsed.results.length > 0) {
      const deletedCount = parsed.results.filter((r) => r.status === 'deleted').length;
      if (deletedCount === uniqueIds.length) {
        return { count: deletedCount, authDeleted: true };
      }
      const errMsg = parsed.results.find((r) => r.status === 'error')?.error;
      if (errMsg && deletedCount === 0 && !/no users provided/i.test(errMsg)) {
        throw new ApiError(errMsg, 400);
      }
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Fallback below if Edge Function isn't updated or reachable
  }

  // Direct Admin RLS DB deletion fallback (removes faculty_profiles, student_profiles, and profiles)
  const { data: targetProfiles } = await supabase
    .from('profiles')
    .select('id, email')
    .in('id', uniqueIds);
  const emails = (targetProfiles || []).map((p) => String(p.email || '').toLowerCase()).filter(Boolean);

  await supabase.from('faculty_profiles').delete().in('user_id', uniqueIds);
  if (emails.length > 0) {
    await supabase.from('faculty_profiles').delete().in('email', emails);
  }
  await supabase.from('student_profiles').delete().in('user_id', uniqueIds);

  const { data: deletedRows, error: profDelErr } = await supabase
    .from('profiles')
    .delete()
    .in('id', uniqueIds)
    .select('id');

  if (profDelErr) throw new ApiError(profDelErr.message, 400);
  if (!deletedRows || deletedRows.length === 0) {
    throw new ApiError('No matching account records were deleted (check admin permissions).', 403);
  }

  return {
    count: deletedRows.length,
    authDeleted: false,
    warning: 'Account removed from Campus Connect directory. Re-deploy admin-create-users Edge Function in Supabase Dashboard to also purge old auth.users entries.',
  };
}

function resolveStudentBatchInfo(classCodeLike: unknown, fallbackYear?: unknown) {
  const code = typeof classCodeLike === 'string' ? classCodeLike.trim().toUpperCase() : '';
  const batch = extractBatchFromClassCode(code);
  const isGraduated = batch ? isBatchGraduated(batch) : false;
  const year = isGraduated
    ? null
    : batch
      ? calculateYearFromBatch(batch)
      : typeof fallbackYear === 'number' && !Number.isNaN(fallbackYear)
        ? fallbackYear
        : typeof fallbackYear === 'string' && /^\d+$/.test(fallbackYear)
          ? Number(fallbackYear)
          : null;
  return {
    class_code: code || null,
    batch,
    is_graduated: isGraduated,
    year,
    year_label: isGraduated ? 'Graduated' : formatOrdinalYear(year),
    academic_year: getAcademicYearLabel(),
  };
}

function matchesStudentClass(entry: RecordItem, stu: RecordItem): boolean {
  const stuCode = String(stu.class_code || stu.section || '').trim().toUpperCase();
  const entryCode = String(entry.class_code || entry.class_name || '').trim().toUpperCase();
  if (!entryCode) return false;
  if (stuCode) {
    if (entryCode === stuCode) return true;
    return entryCode.split(/[,/;\s]+/).includes(stuCode);
  }
  const yearStr = stu.year ? String(stu.year) : '';
  return Boolean(yearStr && entryCode.includes(yearStr));
}

// Helper to get active user profile
async function getCurrentUserProfile(): Promise<User | null> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    throw new ApiError(sessionError.message, 401);
  }
  if (!session?.user) return null;

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error) {
    console.error('Database error loading profile:', error);
    throw new ApiError(`Error loading profile: ${error.message}`, 500);
  }

  if (!profile) {
    await supabase.auth.signOut();
    throw new ApiError('Account not provisioned, contact admin', 403);
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    throw new ApiError('Your account has been deactivated.', 403);
  }

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    display_name: profile.display_name,
    last_password_changed_at: (profile as { last_password_changed_at?: string | null }).last_password_changed_at ?? null,
  };
}

async function resolveFacultyForUser(user: User): Promise<RecordItem | null> {
  const { data: byUserId } = await supabase
    .from('faculty_profiles')
    .select('id, user_id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active')
    .eq('user_id', user.id)
    .maybeSingle();
  if (byUserId) return byUserId as RecordItem;

  if (user.email) {
    const { data: byEmail } = await supabase
      .from('faculty_profiles')
      .select('id, user_id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active')
      .ilike('email', user.email)
      .maybeSingle();
    if (byEmail) return byEmail as RecordItem;
  }

  if (user.role === 'hod') {
    const { data: byHod } = await supabase
      .from('faculty_profiles')
      .select('id, user_id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active')
      .or('faculty_alias.eq.faculty2,designation.ilike.%head of department%')
      .maybeSingle();
    if (byHod) return byHod as RecordItem;
  }

  return null;
}

function mapStudentDirectoryRow(s: any) {
  const regNo = s.register_number || s.student_id || '—';
  const profileEmail = s.profile?.email;
  const autoEmail = regNo !== '—' ? `${regNo}@kare.ac.in` : '—';
  const batchInfo = resolveStudentBatchInfo(s.class_code || s.section, s.year);
  return {
    id: s.id,
    user_id: s.user_id,
    register_number: regNo,
    student_id: s.student_id || regNo,
    name: s.profile?.display_name || 'Student',
    display_name: s.profile?.display_name || 'Student',
    email: profileEmail || autoEmail,
    class_code: s.class_code || s.section || '—',
    batch: batchInfo.batch,
    is_graduated: batchInfo.is_graduated,
    year: batchInfo.year ?? '—',
    year_label: batchInfo.year_label,
    section: s.section || '—',
    phone: s.phone || '',
    parent_name: s.parent_name || '',
    parent_phone: s.parent_phone || '',
    address: s.address || '',
    is_active: (s.profile?.is_active ?? true) && !batchInfo.is_graduated,
  };
}

function normalizeDocumentPath(storagePath: string): string {
  return String(storagePath || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/^documents\//i, '');
}

function resolveDocumentFilename(storagePath: string, filename: string): string {
  let cleanName = String(filename || 'document.pdf')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .trim();
  if (!cleanName) cleanName = 'document.pdf';

  if (!/\.[a-z0-9]{2,5}$/i.test(cleanName)) {
    const extMatch = storagePath.match(/(\.[a-z0-9]{2,5})(?:\?.*)?$/i);
    cleanName += extMatch ? extMatch[1] : '.pdf';
  }
  return cleanName;
}

function formatStorageError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string' && err.trim() && err.trim() !== '{}') return err;
  if (typeof err === 'object') {
    const rec = err as { message?: string; error?: string; statusCode?: string | number };
    const msg = rec.message || rec.error;
    if (msg && msg.trim() && msg.trim() !== '{}') return msg;
    if (rec.statusCode) return `${fallback} (HTTP ${rec.statusCode})`;
  }
  return fallback;
}

async function fetchValidatedDocumentBlob(
  storagePath: string,
  filename: string,
  mimeType?: string,
): Promise<{ blob: Blob; cleanName: string; cleanPath: string }> {
  const cleanPath = normalizeDocumentPath(storagePath);
  if (!cleanPath) {
    throw new Error('Document storage path is missing.');
  }
  const cleanName = resolveDocumentFilename(cleanPath, filename);

  const { data, error } = await supabase.storage.from('documents').download(cleanPath);
  if (error || !data) {
    throw new Error(formatStorageError(error, 'Could not download document from storage.'));
  }
  if (data.size === 0) {
    throw new Error('Downloaded document is empty.');
  }
  if (data.type && (data.type.includes('application/json') || data.type.startsWith('text/html'))) {
    let msg = 'Document could not be downloaded cleanly from storage.';
    try {
      const txt = await data.text();
      if (txt.trim().startsWith('{')) {
        const parsed = JSON.parse(txt) as { message?: string; error?: string };
        msg = parsed.message || parsed.error || msg;
      }
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }

  // Verify PDF magic header when saving/opening a .pdf so corrupt uploads fail loudly instead of saving an unopenable file
  if (cleanName.toLowerCase().endsWith('.pdf')) {
    try {
      const header = await data.slice(0, 8).text();
      if (!header.startsWith('%PDF-')) {
        throw new Error('The stored file is not a valid PDF document. Ask Admin/HOD to re-upload it.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('not a valid PDF')) throw err;
    }
  }

  const resolvedMime =
    mimeType ||
    (data.type && data.type !== 'application/octet-stream'
      ? data.type
      : cleanName.toLowerCase().endsWith('.pdf')
        ? 'application/pdf'
        : 'application/octet-stream');

  const blob = data.type === resolvedMime ? data : new Blob([data], { type: resolvedMime });
  return { blob, cleanName, cleanPath };
}

// Download helper using Supabase storage directly
export async function downloadStorageDocument(storagePath: string, filename: string, mimeType?: string): Promise<void> {
  const { blob, cleanName } = await fetchValidatedDocumentBlob(storagePath, filename, mimeType);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cleanName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Open/preview helper using Supabase signed URL (with validated Blob fallback)
export async function openStorageDocument(storagePath: string, filename: string, mimeType?: string): Promise<void> {
  const cleanPath = normalizeDocumentPath(storagePath);
  if (!cleanPath) {
    throw new Error('Document storage path is missing.');
  }

  const bucket = supabase.storage.from('documents') as {
    createSignedUrl?: (path: string, expiresIn: number) => Promise<{ data: { signedUrl?: string } | null; error: unknown }>;
  };

  if (typeof bucket.createSignedUrl === 'function') {
    const { data, error } = await bucket.createSignedUrl(cleanPath, 300);
    if (!error && data?.signedUrl) {
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
      return;
    }
  }

  const { blob } = await fetchValidatedDocumentBlob(cleanPath, filename, mimeType);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Core API Router communicating directly with Supabase
export const api = {
  downloadDocument: downloadStorageDocument,
  openDocument: openStorageDocument,

  async get<T>(path: string): Promise<T> {
    const [route, queryStr] = path.split('?');
    const params = new URLSearchParams(queryStr || '');

    // 1. Auth current user
    if (route === '/auth/me') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);
      return user as unknown as T;
    }

    // 2. Department Overview Counts (Students see their own class count; faculty/HOD/admin see department total)
    if (route === '/overview/counts') {
      const user = await getCurrentUserProfile().catch(() => null);

      const [facRes, procRes, docRes] = await Promise.all([
        supabase.from('faculty_profiles').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('procedures').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('documents').select('*', { count: 'exact', head: true }).eq('is_active', true),
      ]);

      let activeStudents = 0;
      let studentClassCode: string | null = null;

      if (user?.role === 'student') {
        const [{ data: myStuRows }, rpcRes] = await Promise.all([
          supabase
            .from('student_profiles')
            .select('class_code, section, year')
            .eq('user_id', user.id),
          typeof supabase.rpc === 'function'
            ? Promise.resolve(supabase.rpc('get_my_class_student_count')).catch(() => ({ data: null, error: { message: 'RPC unavailable' } }))
            : Promise.resolve({ data: null, error: { message: 'RPC unavailable' } }),
        ]);

        const myStu = Array.isArray(myStuRows) ? myStuRows[0] : myStuRows;
        const rawCode = String(myStu?.class_code || myStu?.section || '').trim().toUpperCase();
        studentClassCode = rawCode || null;

        if (!rpcRes?.error && typeof rpcRes?.data === 'number') {
          activeStudents = rpcRes.data;
        } else if (myStu && !resolveStudentBatchInfo(myStu.class_code || myStu.section, myStu.year).is_graduated) {
          activeStudents = 1;
        }
      } else {
        const { data: stuRows } = await supabase
          .from('student_profiles')
          .select('class_code, section, year');

        activeStudents = (stuRows || []).filter(
          (s) => !resolveStudentBatchInfo(s.class_code || s.section, s.year).is_graduated,
        ).length;
      }

      return {
        active_faculty: facRes.count || 0,
        active_students: activeStudents,
        student_class_code: studentClassCode,
        active_procedures: procRes.count || 0,
        active_documents: docRes.count || 0,
      } as unknown as T;
    }

    // 3. Student: "My faculty" (uses student_timetable_view so RLS allows student access)
    if (route === '/student/my-faculty') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      // Fetch student profile
      const { data: stu } = await supabase
        .from('student_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!stu || (!stu.class_code && !stu.section && !stu.year)) {
        return {
          class_info: stu ? { ...resolveStudentBatchInfo(stu.class_code || stu.section, stu.year), section: stu.section } : null,
          faculty: [],
        } as unknown as T;
      }

      const stuBatchInfo = resolveStudentBatchInfo(stu.class_code || stu.section, stu.year);

      // Fetch published timetable entries from student_timetable_view (accessible to students under RLS)
      const [viewRes, facRes] = await Promise.all([
        supabase
          .from('student_timetable_view')
          .select('id, faculty_id, class_code, course_label, faculty_name, faculty_alias, is_hod'),
        supabase
          .from('faculty_profiles')
          .select('id, faculty_id, faculty_alias, full_name, designation, email, phone, cabin, office_hours, is_active'),
      ]);

      const facById = new Map<string, RecordItem>();
      (facRes.data || []).forEach((f) => {
        facById.set(String(f.id), f as RecordItem);
      });

      const classEntries = (viewRes.data || []).filter((e) => matchesStudentClass(e as RecordItem, stu as RecordItem));

      // Group by faculty
      const facultyMap = new Map<string, RecordItem>();
      for (const entry of classEntries) {
        const facId = String(entry.faculty_id || '');
        if (!facId) continue;
        const f = facById.get(facId);
        if (f && f.is_active === false) continue;

        if (!facultyMap.has(facId)) {
          const isHod = Boolean(entry.is_hod) || isHodFaculty(f);
          const resolvedName =
            f?.full_name ||
            (entry.faculty_name && entry.faculty_name !== 'HOD' ? entry.faculty_name : null) ||
            (isHod ? 'Head of Department' : 'Faculty');
          facultyMap.set(facId, {
            id: facId,
            faculty_id: f?.faculty_id || entry.faculty_alias || facId,
            name: resolvedName,
            cabin: isHod ? 'Department Office' : (f?.cabin || 'Not recorded'),
            email: isHod ? 'hod@kare.ac.in' : (f?.email || '—'),
            phone: isHod ? 'Department Office' : (f?.phone || '—'),
            office_hours: isHod ? 'By appointment' : (f?.office_hours || '—'),
            is_hod: isHod,
            subjects: new Set<string>(),
          });
        }

        const facData = facultyMap.get(facId)!;
        if (entry.course_label) (facData.subjects as Set<string>).add(String(entry.course_label));
      }

      const facultyList = Array.from(facultyMap.values());
      const result = facultyList.map((fac) => {
        const subjects = Array.from(fac.subjects as Set<string>).join(', ') || 'CSE Department Subject';
        const isHod = Boolean(fac.is_hod);
        return {
          id: fac.id,
          faculty_id: fac.faculty_id,
          name: fac.name,
          cabin: fac.cabin,
          email: fac.email,
          phone: fac.phone,
          office_hours: fac.office_hours,
          subject: subjects,
          is_hod: isHod,
        };
      });

      return {
        class_info: {
          ...stuBatchInfo,
          section: stu.section || stuBatchInfo.class_code,
        },
        faculty: result,
      } as unknown as T;
    }

    // 3c. Student: All Faculty Cabin, Contact & Availability (includes HOD In cabin / Not available in cabin only)
    if (route === '/student/faculty-availability') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const nowIso = new Date().toISOString();
      const { data: allFac, error: facErr } = await supabase
        .from('faculty_profiles')
        .select('id, faculty_id, faculty_alias, full_name, designation, email, phone, cabin, office_hours, is_active')
        .eq('is_active', true)
        .order('full_name');

      if (facErr) throw new ApiError(facErr.message, 500);
      const facList = (allFac || []) as RecordItem[];

      const nonHodIds = facList.filter((f) => !isHodFaculty(f)).map((f) => String(f.id));
      const hodIds = facList.filter((f) => isHodFaculty(f)).map((f) => String(f.id));

      const [freePeriodsMap, hodUpdatesRes] = await Promise.all([
        enrichFacultyWithFreePeriods(nonHodIds, nowIso),
        hodIds.length > 0
          ? supabase
              .from('availability_updates')
              .select('faculty_id, status, note, message, created_at, expires_at')
              .in('faculty_id', hodIds)
              .in('status', ['In cabin', 'Not in cabin'])
              .gt('expires_at', nowIso)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [] as RecordItem[], error: null }),
      ]);

      const latestHodByFac = new Map<string, RecordItem>();
      ((hodUpdatesRes.data || []) as RecordItem[]).forEach((u) => {
        const fid = String(u.faculty_id || '');
        if (fid && !latestHodByFac.has(fid)) {
          latestHodByFac.set(fid, u);
        }
      });

      const items = facList.map((f) => {
        const isHod = isHodFaculty(f);
        if (isHod) {
          const latestHod = latestHodByFac.get(String(f.id));
          const hodStatus = latestHod?.status === 'In cabin' ? 'In cabin' : 'Not available in cabin';
          return {
            id: f.id,
            faculty_id: f.faculty_id,
            name: f.full_name || 'Head of Department',
            designation: 'Head of Department',
            cabin: f.cabin || 'Department Office',
            email: f.email || 'hod@kare.ac.in',
            phone: f.phone || '—',
            office_hours: f.office_hours || 'By appointment',
            is_hod: true,
            hod_cabin_status: hodStatus,
            hod_cabin_note: latestHod ? String(latestHod.note || latestHod.message || '') : '',
            hod_updated_at: latestHod?.created_at || null,
            free_periods: [],
          };
        }

        return {
          id: f.id,
          faculty_id: f.faculty_id,
          name: f.full_name,
          designation: f.designation || 'Faculty',
          cabin: f.cabin || 'Not recorded',
          email: f.email || '—',
          phone: f.phone || '—',
          office_hours: f.office_hours || '—',
          is_hod: false,
          free_periods: freePeriodsMap.get(String(f.id)) || [],
        };
      });

      items.sort((a, b) => (a.is_hod === b.is_hod ? 0 : a.is_hod ? -1 : 1));
      return { faculty: items } as unknown as T;
    }

    // 3b. Student: Own Profile (Personal details + Class Coordinator)
    if (route === '/student/my-profile') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { data: stu } = await supabase
        .from('student_profiles')
        .select('id, student_id, register_number, class_code, section, year, phone, parent_name, parent_phone, address')
        .eq('user_id', user.id)
        .maybeSingle();

      const batchInfo = stu ? resolveStudentBatchInfo(stu.class_code || stu.section, stu.year) : null;
      const sectionCode = String(stu?.class_code || stu?.section || '').trim().toUpperCase();

      let classCoordinator: RecordItem | null = null;
      if (sectionCode) {
        const { data: coordRow } = await supabase
          .from('class_coordinators')
          .select(`
            id, class_code,
            faculty:faculty_profiles(id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active)
          `)
          .ilike('class_code', sectionCode)
          .maybeSingle();

        const fac = (Array.isArray(coordRow?.faculty) ? coordRow?.faculty[0] : coordRow?.faculty) as unknown as RecordItem | undefined;
        if (fac && fac.is_active !== false) {
          const isHod = isHodFaculty(fac);
          classCoordinator = {
            id: fac.id,
            class_code: coordRow?.class_code || sectionCode,
            full_name: String(fac.full_name || (isHod ? 'Head of Department' : 'Faculty')),
            designation: isHod ? 'Head of Department' : String(fac.designation || 'Class Coordinator'),
            cabin: isHod ? 'Department Office' : String(fac.cabin || '—'),
            email: isHod ? 'hod@kare.ac.in' : String(fac.email || '—'),
            phone: isHod ? 'Department Office' : String(fac.phone || '—'),
            office_hours: isHod ? 'By appointment' : String(fac.office_hours || '—'),
            is_hod: isHod,
          };
        }
      }

      return {
        user,
        student: stu
          ? {
              ...stu,
              register_number: stu.register_number || stu.student_id || '—',
              phone: stu.phone || '',
              parent_name: stu.parent_name || '',
              parent_phone: stu.parent_phone || '',
              address: stu.address || '',
              ...(batchInfo || {}),
            }
          : null,
        class_coordinator: classCoordinator,
      } as unknown as T;
    }

    // 3c. Student: Own Class Timetable (derived from published faculty timetable entries)
    if (route === '/student/my-timetable') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { data: stu } = await supabase
        .from('student_profiles')
        .select('id, class_code, section, year')
        .eq('user_id', user.id)
        .maybeSingle();

      const batchInfo = stu ? resolveStudentBatchInfo(stu.class_code || stu.section, stu.year) : null;
      const classCode = String(stu?.class_code || stu?.section || '').trim().toUpperCase();

      let matchedEntries: RecordItem[] = [];
      const hodRealNameById = new Map<string, string>();
      if (stu && (stu.class_code || stu.section || stu.year)) {
        const [viewRes, facNamesRes] = await Promise.all([
          supabase
            .from('student_timetable_view')
            .select('id, faculty_id, class_code, course_label, room, day_of_week, period_number, start_time, end_time, faculty_name, faculty_alias, is_hod')
            .order('day_of_week', { ascending: true })
            .order('period_number', { ascending: true }),
          supabase
            .from('faculty_profiles')
            .select('id, full_name')
            .eq('is_active', true),
        ]);

        if (viewRes.error) throw new ApiError(viewRes.error.message, 500);
        for (const fp of facNamesRes.data || []) {
          if (fp.id && fp.full_name) hodRealNameById.set(String(fp.id), String(fp.full_name));
        }
        matchedEntries = (viewRes.data || []).filter((e) => matchesStudentClass(e as RecordItem, stu as RecordItem)) as RecordItem[];
      }

      const grid = SCHEDULE_DAYS.map((day) => {
        const periods = PERIOD_SLOTS.map((slot) => {
          const slotEntries = matchedEntries.filter(
            (e) => Number(e.day_of_week) === day.day_of_week && Number(e.period_number) === slot.period,
          );
          const uniqueSlots: Array<{
            id: string;
            course_label: string;
            faculty_name: string;
            room: string | null;
            is_hod: boolean;
          }> = [];
          const seenKeys = new Set<string>();
          for (const entry of slotEntries) {
            const isHod = Boolean(entry.is_hod);
            const courseLabel = String(entry.course_label || 'Scheduled Class').trim();
            const rawFacName = String(entry.faculty_name || '').trim();
            const resolvedFromProfile = hodRealNameById.get(String(entry.faculty_id || ''));
            const facultyName =
              (rawFacName && rawFacName !== 'HOD' ? rawFacName : resolvedFromProfile) ||
              (isHod ? 'Head of Department' : 'Faculty');
            const room = isHod ? null : (entry.room ? String(entry.room) : null);
            const dedupeKey = `${courseLabel}|${facultyName}|${room || ''}`;
            if (!seenKeys.has(dedupeKey)) {
              seenKeys.add(dedupeKey);
              uniqueSlots.push({
                id: String(entry.id),
                course_label: courseLabel,
                faculty_name: facultyName,
                room,
                is_hod: isHod,
              });
            }
          }
          return {
            period: slot.period,
            time_range: slot.timeRange,
            slots: uniqueSlots,
          };
        });
        return {
          day_of_week: day.day_of_week,
          day_name: day.name,
          periods,
        };
      });

      return {
        class_code: classCode || null,
        batch_info: batchInfo,
        entry_count: matchedEntries.length,
        grid,
      } as unknown as T;
    }

    // 4. Student Notifications (HOD availability, teaching-faculty availability, new documents/forms, new procedures)
    if (route === '/student/notifications') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { data: stu } = await supabase
        .from('student_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      const lastSeen = stu?.last_seen_notifications_at || '1970-01-01T00:00:00Z';
      const dismissedSet = new Set<string>(
        Array.isArray((stu as RecordItem | null)?.dismissed_notifications)
          ? ((stu as RecordItem).dismissed_notifications as unknown[]).map((id) => String(id))
          : [],
      );

      // Fetch teaching faculty IDs for the student's class + HOD faculty IDs in parallel
      const [entriesRes, hodFacRes, docsRes, procsRes] = await Promise.all([
        stu && (stu.class_code || stu.section || stu.year)
          ? supabase.from('student_timetable_view').select('faculty_id, class_code')
          : Promise.resolve({ data: [] as Array<{ faculty_id: string; class_code: string }> }),
        supabase
          .from('faculty_profiles')
          .select('id, faculty_alias, designation, full_name')
          .eq('is_active', true),
        supabase
          .from('documents')
          .select('id, title, category, created_at')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(15),
        supabase
          .from('procedures')
          .select('id, title, category, created_at')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(15),
      ]);

      const hodNameById = new Map<string, string>();
      const hodIdSet = new Set<string>();
      for (const f of hodFacRes.data || []) {
        if (isHodFaculty(f as RecordItem)) {
          const fid = String(f.id);
          hodIdSet.add(fid);
          hodNameById.set(fid, String((f as RecordItem).full_name || 'Head of Department'));
        }
      }
      const hodIds = Array.from(hodIdSet);

      const classFacultyIds = stu && (stu.class_code || stu.section || stu.year)
        ? Array.from(
            new Set(
              (entriesRes.data || [])
                .filter((e) => matchesStudentClass(e as RecordItem, stu as RecordItem))
                .map((e) => String(e.faculty_id))
                .filter((fid) => Boolean(fid) && !hodIdSet.has(fid)),
            ),
          )
        : [];

      const [facUpdatesRes, hodUpdatesRes] = await Promise.all([
        classFacultyIds.length > 0 || !(stu && (stu.class_code || stu.section || stu.year))
          ? (() => {
              let q = supabase
                .from('availability_updates')
                .select(`
                  id, faculty_id, status, message, note, day_of_week, period_number, starts_at, expires_at, created_at,
                  faculty:faculty_profiles(full_name, cabin, faculty_alias, designation)
                `)
                .order('created_at', { ascending: false })
                .limit(20);
              if (classFacultyIds.length > 0) {
                q = q.in('faculty_id', classFacultyIds);
              }
              return q;
            })()
          : Promise.resolve({ data: [] as RecordItem[], error: null }),
        hodIds.length > 0
          ? supabase
              .from('availability_updates')
              .select('id, faculty_id, status, message, note, created_at')
              .in('faculty_id', hodIds)
              .in('status', ['In cabin', 'Not in cabin'])
              .order('created_at', { ascending: false })
              .limit(10)
          : Promise.resolve({ data: [] as RecordItem[], error: null }),
      ]);

      if (facUpdatesRes.error) throw new ApiError(facUpdatesRes.error.message, 500);
      if (hodUpdatesRes.error) throw new ApiError(hodUpdatesRes.error.message, 500);

      const notifications: RecordItem[] = [];

      // 4a. HOD cabin availability notifications (always included for all students, using HOD's real name)
      for (const u of hodUpdatesRes.data || []) {
        const nid = `hod-${String(u.id)}`;
        if (dismissedSet.has(nid)) continue;
        notifications.push({
          id: nid,
          type: 'hod_availability',
          faculty_name: hodNameById.get(String(u.faculty_id)) || 'Head of Department',
          period_text: '',
          status: String(u.status),
          note: String(u.note || u.message || ''),
          created_at: String(u.created_at),
          is_unread: String(u.created_at) > lastSeen,
          link: '/app/faculty-availability',
        });
      }

      // 4b. Class teaching-faculty availability notifications
      for (const u of facUpdatesRes.data || []) {
        const nid = `fac-${String(u.id)}`;
        if (dismissedSet.has(nid)) continue;
        const fac = (Array.isArray(u.faculty) ? u.faculty[0] : u.faculty) as unknown as RecordItem | undefined;
        if (hodIdSet.has(String(u.faculty_id)) || isHodFaculty(fac)) continue;
        const facName = fac?.full_name || 'Faculty';
        const dayStr = getDayName(Number(u.day_of_week));
        const periodSlot = getPeriodSlot(Number(u.period_number));
        const periodStr = periodSlot ? periodSlot.label : u.period_number ? `Period ${u.period_number}` : '';
        const slotText = [dayStr, periodStr].filter(Boolean).join(' ');

        notifications.push({
          id: nid,
          type: 'faculty_availability',
          faculty_name: facName,
          period_text: slotText || 'Free Period',
          status: String(u.status),
          note: String(u.note || u.message || ''),
          created_at: String(u.created_at),
          is_unread: String(u.created_at) > lastSeen,
          link: '/app/my-faculty',
        });
      }

      // 4c. Newly added forms / documents
      for (const d of docsRes.data || []) {
        const nid = `doc-${String(d.id)}`;
        if (dismissedSet.has(nid)) continue;
        notifications.push({
          id: nid,
          type: 'document',
          title: String(d.title || 'New document'),
          category: String(d.category || 'Document'),
          faculty_name: 'Department Office',
          status: 'Added',
          period_text: '',
          note: '',
          created_at: String(d.created_at),
          is_unread: String(d.created_at) > lastSeen,
          link: '/app/documents',
        });
      }

      // 4d. Newly added procedures
      for (const p of procsRes.data || []) {
        const nid = `proc-${String(p.id)}`;
        if (dismissedSet.has(nid)) continue;
        notifications.push({
          id: nid,
          type: 'procedure',
          title: String(p.title || 'New procedure'),
          category: String(p.category || 'Procedure'),
          faculty_name: 'Department Office',
          status: 'Added',
          period_text: '',
          note: '',
          created_at: String(p.created_at),
          is_unread: String(p.created_at) > lastSeen,
          link: `/app/procedures?open=${encodeURIComponent(String(p.id))}`,
        });
      }

      notifications.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const limited = notifications.slice(0, 25);
      const unreadCount = limited.filter((n) => n.is_unread).length;
      return { notifications: limited, unread_count: unreadCount } as unknown as T;
    }

    // 5. In-Charges (reuses student_timetable_view + enrichFacultyWithFreePeriods like "My faculty")
    if (route === '/in-charges') {
      const [respRes, ttClassRes, stuClassRes] = await Promise.all([
        supabase
          .from('responsibilities')
          .select(`
            id, name, role_name, description, year_scope, is_year_coordinator, is_custom_role, is_active,
            assignments:faculty_responsibilities(
              effective_from, effective_to,
              faculty:faculty_profiles(id, faculty_id, faculty_alias, designation, full_name, email, phone, cabin, office_hours, is_active)
            )
          `)
          .eq('is_active', true)
          .order('name'),
        supabase.from('student_timetable_view').select('class_code'),
        supabase.from('student_profiles').select('class_code, section'),
      ]);

      if (respRes.error) throw new ApiError(respRes.error.message, 500);
      const respList = respRes.data || [];

      const batchSet = new Set<number>();
      for (const e of ttClassRes.data || []) {
        const b = extractBatchFromClassCode(e.class_code);
        if (b && !isBatchGraduated(b)) batchSet.add(b);
      }
      for (const s of stuClassRes.data || []) {
        const b = extractBatchFromClassCode(s.class_code || s.section);
        if (b && !isBatchGraduated(b)) batchSet.add(b);
      }

      const batchCoordinators: RecordItem[] = [];
      const customInCharges: RecordItem[] = [];
      const otherInCharges: RecordItem[] = [];

      for (const r of respList) {
        const activeAssignment = (r.assignments || []).find((a: RecordItem) => (a.faculty as RecordItem)?.is_active);
        const fac = activeAssignment?.faculty as RecordItem | undefined;
        const isHod = isHodFaculty(fac);

        const batchScope = parseBatchScope(r.year_scope);
        const isGraduatedBatch = batchScope ? isBatchGraduated(batchScope) : false;
        if (r.is_year_coordinator && batchScope && !isGraduatedBatch) {
          batchSet.add(batchScope);
        }

        const calculatedYear = batchScope ? calculateYearFromBatch(batchScope) : null;
        const roleTitle = r.is_year_coordinator && batchScope
          ? `${batchScope} Batch Coordinator`
          : (r.role_name || r.name);

        const facId = fac?.id ? String(fac.id) : undefined;
        const item = {
          id: r.id,
          name: roleTitle,
          role_name: roleTitle,
          description: r.description,
          year_scope: batchScope,
          batch: batchScope,
          is_graduated: isGraduatedBatch,
          calculated_year: calculatedYear,
          year_label: isGraduatedBatch ? 'Graduated' : formatOrdinalYear(calculatedYear),
          batch_label: batchScope ? formatBatchWithYear(batchScope) : null,
          is_year_coordinator: r.is_year_coordinator,
          is_custom_role: r.is_custom_role,
          faculty_id: facId,
          faculty_name: fac?.full_name || (isHod ? 'Head of Department' : 'Unassigned'),
          cabin: isHod ? 'Department Office' : (fac?.cabin || '—'),
          email: isHod ? 'hod@kare.ac.in' : (fac?.email || '—'),
          phone: isHod ? 'Department Office' : (fac?.phone || '—'),
          office_hours: isHod ? 'By appointment' : (fac?.office_hours || '—'),
          is_hod: isHod,
        };

        if (r.is_year_coordinator && batchScope) {
          if (!isGraduatedBatch) {
            batchCoordinators.push(item);
          }
        } else if (r.is_custom_role) {
          customInCharges.push(item);
        } else if (!r.is_year_coordinator) {
          otherInCharges.push(item);
        }
      }

      const batches = Array.from(batchSet).sort((a, b) => a - b);
      batchCoordinators.sort((a, b) => Number(a.batch) - Number(b.batch));

      return {
        batches,
        batch_coordinators: batchCoordinators,
        year_coordinators: batchCoordinators,
        custom_in_charges: customInCharges,
        other_in_charges: [...customInCharges, ...otherInCharges],
      } as unknown as T;
    }

    // 5b. HOD: Responsibility Reassignment History (Audit log, HOD & Admin only)
    if (route === '/hod/responsibility-history') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      const { data, error } = await supabase
        .from('responsibility_history')
        .select(`
          id, responsibility_id, role_name,
          old_faculty_id, old_faculty_name,
          new_faculty_id, new_faculty_name,
          changed_by, changed_at,
          changer:profiles(display_name, email)
        `)
        .order('changed_at', { ascending: false })
        .limit(50);

      if (error) throw new ApiError(error.message, 500);

      const mapped = (data || []).map((h: any) => ({
        id: h.id,
        responsibility_id: h.responsibility_id,
        role_name: h.role_name,
        old_faculty_name: h.old_faculty_name || 'None',
        new_faculty_name: h.new_faculty_name || 'Unassigned',
        changed_at: h.changed_at,
        changed_by_name: h.changer?.display_name || h.changer?.email || 'HOD',
      }));

      return mapped as unknown as T;
    }

    // 5c. Class Coordinators & Change History (HOD & Admin)
    if (route === '/class-coordinators') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      const [coordRes, stuRes, ttRes, histRes] = await Promise.all([
        supabase
          .from('class_coordinators')
          .select(`
            id, class_code, faculty_id, assigned_at, updated_at,
            faculty:faculty_profiles(id, faculty_id, faculty_alias, full_name, designation, cabin, email, phone, office_hours, is_active)
          `)
          .order('class_code'),
        supabase.from('student_profiles').select('class_code, section, year'),
        supabase.from('student_timetable_view').select('class_code'),
        supabase
          .from('class_coordinator_history')
          .select(`
            id, class_code, old_faculty_id, old_faculty_name,
            new_faculty_id, new_faculty_name, changed_by, changed_at,
            changer:profiles(display_name, email)
          `)
          .order('changed_at', { ascending: false })
          .limit(100),
      ]);

      if (coordRes.error) throw new ApiError(coordRes.error.message, 500);
      if (histRes.error) throw new ApiError(histRes.error.message, 500);

      const sectionCodes = new Set<string>();
      const studentCounts = new Map<string, number>();

      for (const s of stuRes.data || []) {
        const rawCode = String(s.class_code || s.section || '').trim().toUpperCase();
        if (!rawCode) continue;
        const batchInfo = resolveStudentBatchInfo(rawCode, s.year);
        if (batchInfo.is_graduated) continue;
        sectionCodes.add(rawCode);
        studentCounts.set(rawCode, (studentCounts.get(rawCode) || 0) + 1);
      }

      for (const t of ttRes.data || []) {
        const raw = String(t.class_code || '').trim().toUpperCase();
        if (!raw) continue;
        for (const token of raw.split(/[,/;\s]+/).filter(Boolean)) {
          const batch = extractBatchFromClassCode(token);
          if (batch && !isBatchGraduated(batch)) {
            sectionCodes.add(token);
          }
        }
      }

      const coordMap = new Map<string, any>();
      const facultySections: Record<string, string[]> = {};

      for (const row of coordRes.data || []) {
        const code = String(row.class_code || '').trim().toUpperCase();
        if (!code) continue;
        sectionCodes.add(code);
        coordMap.set(code, row);
        const fac = (Array.isArray(row.faculty) ? row.faculty[0] : row.faculty) as unknown as RecordItem | undefined;
        if (fac?.id && fac.is_active !== false) {
          const fid = String(fac.id);
          facultySections[fid] = facultySections[fid] ? [...facultySections[fid], code] : [code];
        }
      }

      const sections = Array.from(sectionCodes)
        .sort((a, b) => a.localeCompare(b))
        .map((code) => {
          const row = coordMap.get(code);
          const fac = (Array.isArray(row?.faculty) ? row?.faculty[0] : row?.faculty) as unknown as RecordItem | undefined;
          const activeFac = fac && fac.is_active !== false ? fac : null;
          const batchInfo = resolveStudentBatchInfo(code);
          return {
            id: row?.id || null,
            class_code: code,
            batch: batchInfo.batch,
            year_label: batchInfo.year_label,
            student_count: studentCounts.get(code) || 0,
            faculty_id: activeFac ? String(activeFac.id) : null,
            faculty_name: activeFac ? String(activeFac.full_name || 'Faculty') : 'Unassigned',
            designation: activeFac ? String(activeFac.designation || 'Faculty') : '—',
            cabin: activeFac ? String(activeFac.cabin || '—') : '—',
            email: activeFac ? String(activeFac.email || '—') : '—',
            phone: activeFac ? String(activeFac.phone || '—') : '—',
            office_hours: activeFac ? String(activeFac.office_hours || '—') : '—',
            assigned_at: row?.assigned_at || null,
          };
        });

      const history = (histRes.data || []).map((h: any) => ({
        id: h.id,
        class_code: h.class_code,
        old_faculty_name: h.old_faculty_name || 'Unassigned',
        new_faculty_name: h.new_faculty_name || 'Unassigned',
        changed_at: h.changed_at,
        changed_by_name: h.changer?.display_name || h.changer?.email || 'Leadership',
      }));

      return { sections, history, faculty_sections: facultySections } as unknown as T;
    }

    // 5d. Faculty: My Coordinated Sections & Students
    if (route === '/faculty/my-coordinated-students') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const fac = await resolveFacultyForUser(user);
      if (!fac?.id) {
        return { faculty: null, sections: [], students: [] } as unknown as T;
      }

      const { data: coordRows, error: cErr } = await supabase
        .from('class_coordinators')
        .select('id, class_code, assigned_at')
        .eq('faculty_id', fac.id)
        .order('class_code');

      if (cErr) throw new ApiError(cErr.message, 500);

      const sectionCodes = Array.from(
        new Set((coordRows || []).map((c) => String(c.class_code || '').trim().toUpperCase()).filter(Boolean)),
      );

      if (sectionCodes.length === 0) {
        return { faculty: fac, sections: [], students: [] } as unknown as T;
      }

      const { data: stuRows, error: sErr } = await supabase
        .from('student_profiles')
        .select(`
          id, user_id, student_id, register_number, section, year, class_code,
          phone, parent_name, parent_phone, address, created_at,
          profile:profiles(id, display_name, email, is_active)
        `)
        .order('register_number', { ascending: true });

      if (sErr) throw new ApiError(sErr.message, 500);

      const sectionSet = new Set(sectionCodes);
      const students = (stuRows || [])
        .map((s) => mapStudentDirectoryRow(s))
        .filter((s) => sectionSet.has(String(s.class_code || '').trim().toUpperCase()));

      const sections = sectionCodes.map((code) => {
        const batchInfo = resolveStudentBatchInfo(code);
        return {
          class_code: code,
          batch: batchInfo.batch,
          year_label: batchInfo.year_label,
          student_count: students.filter((s) => String(s.class_code).toUpperCase() === code).length,
        };
      });

      return { faculty: fac, sections, students } as unknown as T;
    }

    // 6. Procedures
    if (route === '/procedures') {
      const { data, error } = await supabase
        .from('procedures')
        .select(`
          *,
          responsible_faculty:faculty_profiles(id, full_name, designation, cabin, email)
        `)
        .eq('is_active', true)
        .order('title');

      if (error) throw new ApiError(error.message, 500);
      return (data || []) as unknown as T;
    }

    // 7. Documents
    if (route === '/documents') {
      const { data, error } = await supabase
        .from('documents')
        .select('*')
        .eq('is_active', true)
        .order('title');

      if (error) throw new ApiError(error.message, 500);
      return (data || []) as unknown as T;
    }

    // 8. Faculty: "My timetable" & Profile
    if (route === '/faculty/my-schedule') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      // Find faculty profile linked to this user (with email / HOD fallback)
      let { data: fac } = await supabase
        .from('faculty_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!fac && user.email) {
        const { data: facByEmail } = await supabase
          .from('faculty_profiles')
          .select('*')
          .ilike('email', user.email)
          .maybeSingle();
        fac = facByEmail;
      }
      if (!fac && user.role === 'hod') {
        const { data: hodFac } = await supabase
          .from('faculty_profiles')
          .select('*')
          .or('faculty_alias.eq.faculty2,designation.ilike.%head of department%')
          .maybeSingle();
        fac = hodFac;
      }

      if (!fac) {
        return {
          faculty: null,
          grid: [],
          free_slots: [],
        } as unknown as T;
      }

      // Fetch published timetable entries for this faculty
      const { data: publishedUploads, error: pubErr } = await supabase
        .from('timetable_uploads')
        .select('id')
        .eq('status', 'published');

      if (pubErr) throw new ApiError(`Unable to load published timetable: ${pubErr.message}`, 500);

      const uploadIds = (publishedUploads || []).map((u) => u.id);
      let entries: RecordItem[] = [];

      if (uploadIds.length > 0) {
        const { data: eList, error: entryErr } = await supabase
          .from('timetable_entries')
          .select('*')
          .eq('faculty_id', fac.id)
          .in('upload_id', uploadIds);
        if (entryErr) throw new ApiError(`Unable to load timetable entries: ${entryErr.message}`, 500);
        entries = eList || [];
      }

      // Fetch faculty's recent availability updates
      const { data: availList, error: availErr } = await supabase
        .from('availability_updates')
        .select('*')
        .eq('faculty_id', fac.id)
        .order('created_at', { ascending: false });
      if (availErr) throw new ApiError(`Unable to load availability updates: ${availErr.message}`, 500);

      // Build 5 days (Mon-Fri) x 8 periods grid from single source of truth
      const grid = [];
      const freeSlots = [];

      for (const dayCfg of SCHEDULE_DAYS) {
        const dayRow = [];
        for (const slotInfo of PERIOD_SLOTS) {
          const taught = entries.find((e) => {
            if (Number(e.day_of_week) !== dayCfg.day_of_week) return false;
            if (e.period_number !== null && e.period_number !== undefined) {
              return Number(e.period_number) === slotInfo.period;
            }
            return String(e.start_time || '').slice(0, 5) === slotInfo.start;
          });

          if (taught) {
            const classCode = String(taught.class_code || taught.class_name || 'Class');
            const batchInfo = resolveStudentBatchInfo(classCode);
            dayRow.push({
              day_of_week: dayCfg.day_of_week,
              period: slotInfo.period,
              is_taught: true,
              class_name: classCode,
              batch: batchInfo.batch,
              year: batchInfo.year,
              year_label: batchInfo.year_label,
              subject: taught.course_label || 'Subject',
              room: taught.room_number || taught.room || 'Room',
              time: slotInfo.timeRange,
            });
          } else {
            // Free period
            const currentAvail = (availList || []).find(
              (a) => a.day_of_week === dayCfg.day_of_week && a.period_number === slotInfo.period,
            );
            const slotData = {
              day_of_week: dayCfg.day_of_week,
              day_name: dayCfg.name,
              period: slotInfo.period,
              is_taught: false,
              time: slotInfo.timeRange,
              status: currentAvail?.status || 'Not reported',
              note: currentAvail?.note || currentAvail?.message || '',
              availability_id: currentAvail?.id,
            };
            dayRow.push(slotData);
            freeSlots.push(slotData);
          }
        }
        grid.push({ day_name: dayCfg.name, day_of_week: dayCfg.day_of_week, periods: dayRow });
      }

      return {
        faculty: fac,
        grid,
        free_slots: freeSlots,
      } as unknown as T;
    }

    // 9. Faculty: "Profile and responsibilities"
    if (route === '/faculty/my-profile') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      let { data: fac, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            effective_from, effective_to,
            responsibility:responsibilities(*)
          )
        `)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!fac && user.email) {
        const { data: facByEmail } = await supabase
          .from('faculty_profiles')
          .select(`
            *,
            assignments:faculty_responsibilities(
              effective_from, effective_to,
              responsibility:responsibilities(*)
            )
          `)
          .ilike('email', user.email)
          .maybeSingle();
        fac = facByEmail;
      }
      if (!fac && user.role === 'hod') {
        const { data: hodFac } = await supabase
          .from('faculty_profiles')
          .select(`
            *,
            assignments:faculty_responsibilities(
              effective_from, effective_to,
              responsibility:responsibilities(*)
            )
          `)
          .or('faculty_alias.eq.faculty2,designation.ilike.%head of department%')
          .maybeSingle();
        fac = hodFac;
      }

      if (error && !fac) throw new ApiError(error.message, 500);

      const responsibilities = (fac?.assignments || [])
        .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
        .map((a: RecordItem) => a.responsibility as RecordItem);

      return { faculty: fac, responsibilities } as unknown as T;
    }

    // 10. HOD: Overall Staff and Students breakdown
    if (route === '/hod/staff-students') {
      const [facultyRes, studentsRes] = await Promise.all([
        supabase.from('faculty_profiles').select('id, full_name, designation, is_active').order('designation'),
        supabase.from('student_profiles').select('id, student_id, class_code, year, section'),
      ]);

      const staff = (facultyRes.data || []).filter((f) => f.is_active);
      const students = studentsRes.data || [];

      // Breakdown staff by designation
      const staffByDesignation: Record<string, number> = {};
      staff.forEach((f) => {
        const des = f.designation || 'Other / Not Assigned';
        staffByDesignation[des] = (staffByDesignation[des] || 0) + 1;
      });

      // Breakdown active (non-graduated) students by calculated academic year and batch/class
      const studentsByYear: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0 };
      const studentsByBatch: Record<string, number> = {};
      const studentsBySection: Record<string, number> = {};
      let activeStudentsTotal = 0;
      let graduatedStudentsTotal = 0;

      students.forEach((s) => {
        const info = resolveStudentBatchInfo(s.class_code || s.section, s.year);
        if (info.is_graduated) {
          graduatedStudentsTotal++;
          return;
        }
        activeStudentsTotal++;

        const yrKey = String(info.year || 'Other');
        studentsByYear[yrKey] = (studentsByYear[yrKey] || 0) + 1;

        if (info.batch) {
          const bKey = `${info.batch} Batch (${info.year_label})`;
          studentsByBatch[bKey] = (studentsByBatch[bKey] || 0) + 1;
        }

        const classLabel = info.class_code || (s.section ? String(s.section).toUpperCase() : '');
        if (classLabel) {
          const secKey = info.batch
            ? `${classLabel} (${info.batch} Batch · ${info.year_label})`
            : `${info.year_label} - ${classLabel}`;
          studentsBySection[secKey] = (studentsBySection[secKey] || 0) + 1;
        }
      });

      return {
        staff_total: staff.length,
        staff_by_designation: staffByDesignation,
        students_total: activeStudentsTotal,
        graduated_students_total: graduatedStudentsTotal,
        academic_year: getAcademicYearLabel(),
        students_by_year: studentsByYear,
        students_by_batch: studentsByBatch,
        students_by_section: studentsBySection,
      } as unknown as T;
    }

    // 11. Today's Reported Availability for All Faculty (HOD & Faculty overview)
    if (route === '/availability/all') {
      const { data: facultyList, error: fErr } = await supabase
        .from('faculty_profiles')
        .select(`
          id, faculty_id, full_name, designation, cabin,
          updates:availability_updates(*)
        `)
        .eq('is_active', true)
        .order('full_name');

      if (fErr) throw new ApiError(fErr.message, 500);

      const today = new Date().getDay(); // 0=Sun, 1=Mon .. 5=Fri, 6=Sat
      const weekdayToday = today >= 1 && today <= 5 ? today : null;

      const list = (facultyList || []).map((f) => {
        const activeUpdates = (f.updates || []).filter((u: RecordItem) => {
          if (weekdayToday !== null && u.day_of_week === weekdayToday) return true;
          return u.status === 'open' || u.status === 'Open' || u.status === 'busy' || u.status === 'Busy';
        });

        return {
          id: f.id,
          faculty_id: f.faculty_id,
          full_name: f.full_name,
          designation: f.designation || 'Faculty',
          cabin: f.cabin || 'Not recorded',
          updates: activeUpdates,
        };
      });

      return list as unknown as T;
    }

    // 12. Faculty list
    if (route === '/faculty') {
      const user = await getCurrentUserProfile();
      const { data: faculty, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            id, effective_from, effective_to,
            responsibility:responsibilities(*)
          ),
          availability:availability_updates(*),
          timetable_entries(
            id, day_of_week, start_time, end_time, course_label,
            upload:timetable_uploads(*)
          )
        `)
        .eq('is_active', true)
        .order('full_name');

      if (error) throw new ApiError(error.message, 500);

      const mapped = (faculty || []).map((f) => ({
        id: f.id,
        user_id: f.user_id,
        faculty_id: f.faculty_id,
        faculty_alias: f.faculty_alias,
        full_name: f.full_name,
        designation: f.designation,
        email: f.email,
        phone: f.phone,
        cabin: f.cabin,
        office_hours: f.office_hours,
        bio: f.bio,
        is_self: user !== null && f.user_id === user.id,
        responsibilities: (f.assignments || [])
          .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
          .map((a: RecordItem) => a.responsibility as RecordItem),
      }));

      return mapped as unknown as T;
    }

    // 12b. Single faculty public profile with free periods & reported availability (for student search)
    if (route.startsWith('/faculty/') && route.endsWith('/public-profile')) {
      const id = route.replace('/faculty/', '').replace('/public-profile', '');

      const { data: fac, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            id, effective_from, effective_to,
            responsibility:responsibilities(*)
          )
        `)
        .eq('id', id)
        .single();

      if (error || !fac) throw new ApiError('Faculty member not found', 404);

      const isHod = fac.faculty_alias === 'faculty2' || (fac.designation || '').toLowerCase().includes('head of department');

      const responsibilities = (fac.assignments || [])
        .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
        .map((a: RecordItem) => {
          const r = a.responsibility as RecordItem;
          return {
            id: r.id,
            name: r.role_name || r.name,
            role_name: r.role_name || r.name,
            description: r.description,
          };
        });

      if (isHod) {
        // HOD Privacy Rule: show only subject label and "HOD", never free periods, room, or availability
        return {
          id: fac.id,
          faculty_id: fac.faculty_id,
          name: fac.full_name || 'Head of Department',
          full_name: fac.full_name || 'Head of Department',
          designation: 'Head of Department',
          cabin: '—',
          subject: 'CSE Department Administration / Leadership',
          is_hod: true,
          email: fac.email,
          phone: fac.phone,
          responsibilities,
          free_periods: [],
        } as unknown as T;
      }

      const viewer = await getCurrentUserProfile();
      const hideAvailabilityForFaculty = viewer?.role === 'faculty';

      // Regular faculty: omit timetable & availability when viewed by another faculty member
      const freePeriods = hideAvailabilityForFaculty
        ? []
        : (await enrichFacultyWithFreePeriods([String(fac.id)], new Date().toISOString())).get(String(fac.id)) || [];

      return {
        id: fac.id,
        faculty_id: fac.faculty_id,
        name: fac.full_name,
        full_name: fac.full_name,
        designation: fac.designation || 'Faculty',
        cabin: fac.cabin || 'Cabin not recorded',
        office_hours: fac.office_hours || null,
        email: fac.email,
        phone: fac.phone,
        bio: fac.bio,
        is_hod: false,
        responsibilities,
        free_periods: freePeriods,
      } as unknown as T;
    }

    // 13. Single faculty detail
    if (route.startsWith('/faculty/')) {
      const id = route.replace('/faculty/', '');
      const user = await getCurrentUserProfile();
      const { data: f, error } = await supabase
        .from('faculty_profiles')
        .select(`
          *,
          assignments:faculty_responsibilities(
            id, effective_from, effective_to,
            responsibility:responsibilities(*)
          )
        `)
        .eq('id', id)
        .single();

      if (error || !f) throw new ApiError('Faculty member not found', 404);

      return {
        ...f,
        is_self: user !== null && f.user_id === user.id,
        responsibilities: (f.assignments || [])
          .filter((a: RecordItem) => (a.responsibility as RecordItem)?.is_active)
          .map((a: RecordItem) => a.responsibility as RecordItem),
      } as unknown as T;
    }

    // 14. Timetable Uploads list
    if (route === '/timetables') {
      const { data: uploads, error } = await supabase
        .from('timetable_uploads')
        .select(`
          *,
          entries:timetable_entries(count)
        `)
        .order('uploaded_at', { ascending: false });

      if (error) throw new ApiError(error.message, 500);
      const mapped = (uploads || []).map((u) => ({
        id: u.id,
        original_filename: u.original_filename,
        status: u.status,
        uploaded_at: u.uploaded_at,
        processing_message: u.processing_message,
        entry_count: Array.isArray(u.entries) ? u.entries[0]?.count || 0 : 0,
      }));
      return mapped as unknown as T;
    }

    // 15. Single Timetable Review
    if (route.startsWith('/timetables/')) {
      const id = route.replace('/timetables/', '');
      const { data: upload, error } = await supabase
        .from('timetable_uploads')
        .select(`
          *,
          entries:timetable_entries(
            id, faculty_id, faculty_alias, day_of_week, period_number, start_time, end_time, course_label, class_code, class_name, room, room_number,
            faculty:faculty_profiles(id, faculty_id, faculty_alias, full_name)
          )
        `)
        .eq('id', id)
        .single();

      if (error || !upload) throw new ApiError('Timetable upload not found', 404);

      return {
        id: upload.id,
        original_filename: upload.original_filename,
        status: upload.status,
        uploaded_at: upload.uploaded_at,
        processing_message: upload.processing_message,
        entries: (upload.entries || []).map((e: RecordItem) => {
          const slotInfo = getPeriodSlot(e.period_number as number | null | undefined);
          const facObj = e.faculty as RecordItem | undefined;
          const resolvedClass = String(e.class_code || e.class_name || '');
          const resolvedRoom = String(e.room || e.room_number || '');
          return {
            id: e.id,
            faculty_id: String(e.faculty_id || facObj?.id || ''),
            faculty_code: String(facObj?.faculty_id || ''),
            faculty_alias: String(e.faculty_alias || facObj?.faculty_alias || ''),
            faculty_name: String(facObj?.full_name || ''),
            day_of_week: e.day_of_week,
            period_number: e.period_number,
            start_time: slotInfo ? slotInfo.start : String(e.start_time || '').slice(0, 5),
            end_time: slotInfo ? slotInfo.end : String(e.end_time || '').slice(0, 5),
            course_label: e.course_label,
            class_code: resolvedClass,
            class_name: resolvedClass,
            room: resolvedRoom,
            room_number: resolvedRoom,
          };
        }),
      } as unknown as T;
    }

    // 16. Admin Overview
    if (route === '/admin/overview') {
      const [facRes, stuRes, procRes, docRes, ttReviewRes] = await Promise.all([
        supabase.from('faculty_profiles').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('student_profiles').select('class_code, section, year'),
        supabase.from('procedures').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('documents').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('timetable_uploads').select('*', { count: 'exact', head: true }).eq('status', 'review'),
      ]);

      const activeStudents = (stuRes.data || []).filter(
        (s) => !resolveStudentBatchInfo(s.class_code || s.section, s.year).is_graduated,
      ).length;

      return {
        active_faculty: facRes.count || 0,
        active_students: activeStudents,
        active_procedures: procRes.count || 0,
        active_documents: docRes.count || 0,
        pending_timetable_reviews: ttReviewRes.count || 0,
      } as unknown as T;
    }

    // 17. Users list (Admin)
    if (route === '/users') {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) throw new ApiError(error.message, 500);
      return data as unknown as T;
    }

    // 17b. Students list (Admin & Faculty)
    if (route === '/students') {
      const { data, error } = await supabase
        .from('student_profiles')
        .select(`
          id,
          user_id,
          student_id,
          register_number,
          section,
          year,
          class_code,
          phone,
          parent_name,
          parent_phone,
          address,
          created_at,
          profile:profiles(id, display_name, email, is_active)
        `)
        .order('created_at', { ascending: false });

      if (error) throw new ApiError(error.message, 500);

      const mapped = (data || []).map((s: any) => mapStudentDirectoryRow(s));

      return mapped as unknown as T;
    }

    // 18. Search (Role-based filtering, subject/role/name matching + relevance ranking)
    if (route === '/search') {
      const q = params.get('q') || '';
      const rawType = (params.get('type') || 'all').toLowerCase();
      const typeFilter = ['all', 'faculty', 'procedure', 'document', 'student'].includes(rawType) ? rawType : 'all';
      const trimmed = q.trim();
      if (!trimmed) return { query: q, results: [] } as unknown as T;

      const user = await getCurrentUserProfile();
      const term = `%${trimmed}%`;
      const qLower = trimmed.toLowerCase();

      const wantFaculty = typeFilter === 'all' || typeFilter === 'faculty';
      const wantProcedure = typeFilter === 'all' || typeFilter === 'procedure';
      const wantDocument = typeFilter === 'all' || typeFilter === 'document';
      const wantStudent = (typeFilter === 'all' || typeFilter === 'student') && user?.role === 'faculty';

      const emptyRes = { data: [] as RecordItem[] };

      const [facByName, resps, proc, doc, courseMatches] = await Promise.all([
        wantFaculty
          ? supabase
              .from('faculty_profiles')
              .select('id, faculty_id, full_name, designation, cabin, faculty_alias')
              .eq('is_active', true)
              .or(`full_name.ilike.${term},designation.ilike.${term},cabin.ilike.${term},faculty_id.ilike.${term}`)
              .limit(15)
          : Promise.resolve(emptyRes),
        wantFaculty
          ? supabase
              .from('responsibilities')
              .select(`
                id, name, role_name, description,
                assignments:faculty_responsibilities(
                  faculty:faculty_profiles(id, faculty_id, full_name, designation, cabin, faculty_alias, is_active)
                )
              `)
              .eq('is_active', true)
              .or(`name.ilike.${term},role_name.ilike.${term},description.ilike.${term}`)
              .limit(15)
          : Promise.resolve(emptyRes),
        wantProcedure
          ? supabase
              .from('procedures')
              .select(`
                id, title, category, description, steps, required_documents,
                responsible_faculty:faculty_profiles(id, full_name, designation, cabin, email)
              `)
              .eq('is_active', true)
              .or(`title.ilike.${term},category.ilike.${term},description.ilike.${term}`)
              .limit(12)
          : Promise.resolve(emptyRes),
        wantDocument
          ? supabase
              .from('documents')
              .select('id, title, category, storage_path, original_filename, mime_type')
              .eq('is_active', true)
              .or(`title.ilike.${term},category.ilike.${term},original_filename.ilike.${term}`)
              .limit(12)
          : Promise.resolve(emptyRes),
        wantFaculty
          ? Promise.resolve()
              .then(() =>
                supabase
                  .from('student_timetable_view')
                  .select('faculty_id, course_label, class_code, faculty_name, faculty_alias, is_hod')
                  .ilike('course_label', term)
                  .limit(20),
              )
              .catch(() => emptyRes)
          : Promise.resolve(emptyRes),
      ]);

      const facultyMap = new Map<string, RecordItem>();

      (facByName.data || []).forEach((f) => {
        const isHod = isHodFaculty(f as RecordItem);
        facultyMap.set(String(f.id), {
          type: 'faculty',
          id: f.id,
          faculty_id: f.id,
          title: f.full_name,
          detail: isHod
            ? 'Head of Department · Leadership'
            : `${f.designation || 'Faculty'} · ${f.cabin ? `Cabin ${f.cabin}` : 'Cabin not recorded'}`,
          is_hod: isHod,
        });
      });

      // From matching responsibilities, add or enrich assigned faculty
      (resps.data || []).forEach((r) => {
        const roleTitle = String(r.role_name || r.name || '');
        (Array.isArray(r.assignments) ? r.assignments : []).forEach((a: RecordItem) => {
          const f = a.faculty as RecordItem | null;
          if (f && f.is_active) {
            const isHod = isHodFaculty(f);
            const fId = String(f.id);
            const existing = facultyMap.get(fId);
            if (existing) {
              existing.detail = isHod
                ? 'Head of Department · Leadership'
                : `${roleTitle} · ${f.designation || 'Faculty'} · ${f.cabin ? `Cabin ${f.cabin}` : 'Cabin not recorded'}`;
            } else {
              facultyMap.set(fId, {
                type: 'faculty',
                id: f.id,
                faculty_id: f.id,
                title: f.full_name,
                detail: isHod
                  ? 'Head of Department · Leadership'
                  : `Role: ${roleTitle} · ${f.designation || 'Faculty'} · ${f.cabin ? `Cabin ${f.cabin}` : 'Cabin not recorded'}`,
                is_hod: isHod,
              });
            }
          }
        });
      });

      // From matching subjects/courses in published timetable view, add or enrich teaching faculty
      const courseRows = (courseMatches.data || []) as RecordItem[];
      if (wantFaculty && courseRows.length > 0) {
        const missingFacIds = Array.from(
          new Set(
            courseRows
              .map((row) => String(row.faculty_id || ''))
              .filter((fid) => fid && !facultyMap.has(fid)),
          ),
        );
        const extraFacById = new Map<string, RecordItem>();
        if (missingFacIds.length > 0) {
          const extraFacRes = await Promise.resolve()
            .then(() =>
              supabase
                .from('faculty_profiles')
                .select('id, faculty_id, full_name, designation, cabin, faculty_alias, is_active')
                .in('id', missingFacIds),
            )
            .catch(() => emptyRes);
          (extraFacRes.data || []).forEach((f) => {
            if (f.is_active !== false) {
              extraFacById.set(String(f.id), f as RecordItem);
            }
          });
        }

        courseRows.forEach((row) => {
          const fid = String(row.faculty_id || '');
          const courseLabel = String(row.course_label || '').trim();
          if (!fid || !courseLabel) return;
          const existing = facultyMap.get(fid);
          if (existing) {
            if (!existing.is_hod && !String(existing.detail || '').includes(courseLabel)) {
              existing.detail = `Teaches ${courseLabel} · ${String(existing.detail || '')}`;
            } else if (existing.is_hod && !String(existing.detail || '').includes(courseLabel)) {
              existing.detail = `Subject: ${courseLabel} · Head of Department`;
            }
            return;
          }
          const f = extraFacById.get(fid);
          if (!f) return;
          const isHod = Boolean(row.is_hod) || isHodFaculty(f);
          facultyMap.set(fid, {
            type: 'faculty',
            id: f.id,
            faculty_id: f.id,
            title: f.full_name,
            detail: isHod
              ? `Subject: ${courseLabel} · Head of Department`
              : `Teaches ${courseLabel} · ${f.designation || 'Faculty'} · ${f.cabin ? `Cabin ${f.cabin}` : 'Cabin not recorded'}`,
            is_hod: isHod,
          });
        });
      }

      const rawResults: RecordItem[] = [
        ...Array.from(facultyMap.values()),
        ...(proc.data || []).map((i) => ({
          type: 'procedure',
          id: i.id,
          title: i.title,
          category: i.category,
          description: i.description,
          steps: Array.isArray(i.steps) ? i.steps : [],
          required_documents: Array.isArray(i.required_documents) ? i.required_documents : [],
          responsible_faculty: i.responsible_faculty || null,
          detail: `${i.category} · ${i.description || 'Verified Procedure'}`,
        })),
        ...(doc.data || []).map((i) => ({
          type: 'document',
          id: i.id,
          title: i.title,
          category: i.category,
          detail: `${i.category} · Official Document`,
          storage_path: i.storage_path,
          original_filename: i.original_filename,
          mime_type: i.mime_type,
        })),
      ];

      // Faculty can also search students by register number or display name
      if (wantStudent) {
        const [stuByReg, stuProfilesByName] = await Promise.all([
          supabase
            .from('student_profiles')
            .select('id, user_id, student_id, register_number, class_code, year, section, profile:profiles(display_name, email)')
            .or(`student_id.ilike.${term},register_number.ilike.${term}`)
            .limit(10),
          Promise.resolve()
            .then(() =>
              supabase
                .from('profiles')
                .select('id, display_name, email')
                .eq('role', 'student')
                .eq('is_active', true)
                .ilike('display_name', term)
                .limit(10),
            )
            .catch(() => emptyRes),
        ]);

        const studentMap = new Map<string, RecordItem>();
        const pushStudentRow = (s: RecordItem) => {
          const sid = String(s.id || s.register_number || s.student_id || '');
          if (!sid || studentMap.has(sid)) return;
          const prof = (Array.isArray(s.profile) ? s.profile[0] : s.profile) as RecordItem | undefined;
          const batchInfo = resolveStudentBatchInfo(
            typeof s.class_code === 'string' ? s.class_code : typeof s.section === 'string' ? s.section : null,
            typeof s.year === 'number' ? s.year : null,
          );
          studentMap.set(sid, {
            type: 'student',
            id: s.id,
            register_number: s.register_number || s.student_id,
            class_code: s.class_code || s.section,
            title: String(prof?.display_name || s.register_number || s.student_id || 'Student'),
            detail: `Reg: ${s.register_number || s.student_id || '—'} · ${batchInfo.batch ? `${batchInfo.batch} Batch · ` : ''}${batchInfo.year_label} · Class ${s.class_code || s.section || '—'}`,
          });
        };

        (stuByReg.data || []).forEach((s) => pushStudentRow(s as RecordItem));

        const matchedUserIds = (stuProfilesByName.data || [])
          .map((p) => String(p.id || ''))
          .filter(Boolean);
        if (matchedUserIds.length > 0) {
          const stuByUser = await Promise.resolve()
            .then(() =>
              supabase
                .from('student_profiles')
                .select('id, user_id, student_id, register_number, class_code, year, section, profile:profiles(display_name, email)')
                .in('user_id', matchedUserIds)
                .limit(10),
            )
            .catch(() => emptyRes);
          (stuByUser.data || []).forEach((s) => pushStudentRow(s as RecordItem));
        }

        rawResults.push(...Array.from(studentMap.values()));
      }

      const scoreItem = (item: RecordItem): number => {
        const title = String(item.title || '').toLowerCase();
        const detail = String(item.detail || '').toLowerCase();
        const reg = String(item.register_number || '').toLowerCase();
        if (title === qLower || (reg && reg === qLower)) return 100;
        if (title.startsWith(qLower) || (reg && reg.startsWith(qLower))) return 70;
        if (title.split(/\s+/).some((word) => word.startsWith(qLower))) return 50;
        if (title.includes(qLower)) return 30;
        if (detail.includes(qLower)) return 15;
        return 5;
      };

      const results = rawResults
        .map((item) => ({ item, score: scoreItem(item) }))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return String(a.item.title || '').localeCompare(String(b.item.title || ''));
        })
        .map(({ item }) => item);

      return { query: q, results } as unknown as T;
    }

    throw new ApiError(`Endpoint GET ${path} not implemented`, 404);
  },

  async post<T>(path: string, body?: unknown): Promise<T> {
    const [route] = path.split('?');

    // 1. Login
    if (route === '/auth/login') {
      const { email, password } = (body as Record<string, string>) || {};
      if (!email || !password) {
        throw new ApiError('Email and password are required', 400);
      }

      const resolved = resolveLoginEmail(email);
      if ('error' in resolved) {
        throw new ApiError(resolved.error, 400);
      }

      let data: { session?: { user?: unknown } | null } | null = null;
      let authErr: unknown = null;
      try {
        const res = await supabase.auth.signInWithPassword({
          email: resolved.email,
          password,
        });
        data = res.data;
        authErr = res.error;
      } catch (caught) {
        const mapped = formatLoginError(caught);
        throw new ApiError(mapped.message, mapped.status);
      }

      if (authErr) {
        const mapped = formatLoginError(authErr);
        throw new ApiError(mapped.message, mapped.status);
      }
      if (!data?.session?.user) {
        throw new ApiError('Authentication succeeded but session could not be established', 401);
      }

      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('User profile could not be loaded', 500);
      return user as unknown as T;
    }

    // 2. Logout
    if (route === '/auth/logout') {
      await supabase.auth.signOut();
      return undefined as unknown as T;
    }

    // 2b. Self-service Change Password (Student and Faculty only)
    if (route === '/auth/change-password') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);
      if (user.role !== 'student' && user.role !== 'faculty') {
        throw new ApiError('Self-service password change is available for student and faculty accounts only.', 403);
      }

      const payload = (body || {}) as { currentPassword?: string; newPassword?: string };
      const currentPassword = String(payload.currentPassword ?? '');
      const newPassword = String(payload.newPassword ?? '');

      if (!currentPassword) {
        throw new ApiError('Current password is required.', 400);
      }
      if (newPassword.length < 6) {
        throw new ApiError('New password must be at least 6 characters.', 400);
      }

      // Verify the user's current password before calling updateUser
      let verifyError: unknown = null;
      try {
        const verifyRes = await supabase.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        });
        verifyError = verifyRes.error;
      } catch (caught) {
        const mapped = formatLoginError(caught);
        throw new ApiError(mapped.message, mapped.status);
      }

      if (verifyError) {
        const mapped = formatLoginError(verifyError);
        if (mapped.message === 'Invalid login credentials') {
          throw new ApiError('Current password is incorrect.', 400);
        }
        throw new ApiError(mapped.message, mapped.status);
      }

      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) {
        throw new ApiError(updateErr.message || 'Unable to update password.', 400);
      }

      const changedAt = new Date().toISOString();
      const { error: profErr } = await supabase
        .from('profiles')
        .update({ last_password_changed_at: changedAt, updated_at: changedAt })
        .eq('id', user.id);

      if (profErr) {
        if (/last_password_changed_at/i.test(profErr.message || '')) {
          await supabase.from('profiles').update({ updated_at: changedAt }).eq('id', user.id);
          return {
            ok: true,
            changed_at: changedAt,
            tracking_warning: 'Password updated, but profiles.last_password_changed_at column is not migrated yet (run supabase/14_password_tracking.sql).',
          } as unknown as T;
        }
        throw new ApiError(`Password updated, but profile timestamp failed: ${profErr.message}`, 500);
      }

      return { ok: true, changed_at: changedAt } as unknown as T;
    }

    // 3. Mark Student Notifications as Read
    if (route === '/student/notifications/mark-read') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const { error } = await supabase
        .from('student_profiles')
        .update({ last_seen_notifications_at: new Date().toISOString() })
        .eq('user_id', user.id);

      if (error) throw new ApiError(error.message, 400);
      return { success: true } as unknown as T;
    }

    // 3b. Dismiss / Remove Student Notification(s)
    if (route === '/student/notifications/dismiss') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const payload = (body || {}) as { id?: string; ids?: string[] };
      const incoming = [
        ...(payload.id ? [String(payload.id).trim()] : []),
        ...(Array.isArray(payload.ids) ? payload.ids.map((v) => String(v).trim()) : []),
      ].filter(Boolean);

      if (incoming.length === 0) {
        return { success: true, dismissed_notifications: [] } as unknown as T;
      }

      const { data: stu, error: fetchErr } = await supabase
        .from('student_profiles')
        .select('id, dismissed_notifications')
        .eq('user_id', user.id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(fetchErr.message, 400);
      if (!stu) throw new ApiError('Student profile not found', 404);

      const current = Array.isArray((stu as RecordItem).dismissed_notifications)
        ? ((stu as RecordItem).dismissed_notifications as unknown[]).map((v) => String(v))
        : [];
      const next = Array.from(new Set([...current, ...incoming])).slice(-200);

      const { error: updErr } = await supabase
        .from('student_profiles')
        .update({
          dismissed_notifications: next,
          last_seen_notifications_at: new Date().toISOString(),
        })
        .eq('user_id', user.id);

      if (updErr) throw new ApiError(updErr.message, 400);
      return { success: true, dismissed_notifications: next } as unknown as T;
    }

    // 4. Update or report Faculty Availability (Supports free periods and HOD manual status)
    if (route === '/faculty/availability') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const payload = body as {
        day_of_week?: number | null;
        period_number?: number | null;
        status: string;
        note?: string;
        is_recurring?: boolean;
      };

      // Get faculty ID (with email / HOD fallback)
      let { data: fac } = await supabase
        .from('faculty_profiles')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!fac && user.email) {
        const { data: facByEmail } = await supabase
          .from('faculty_profiles')
          .select('id')
          .ilike('email', user.email)
          .maybeSingle();
        fac = facByEmail;
      }
      if (!fac && user.role === 'hod') {
        const { data: hodFac } = await supabase
          .from('faculty_profiles')
          .select('id')
          .or('faculty_alias.eq.faculty2,designation.ilike.%head of department%')
          .maybeSingle();
        fac = hodFac;
      }

      if (!fac) throw new ApiError('Faculty profile not linked to account', 400);

      // HOD availability is strictly two-state ("In cabin" | "Not in cabin")
      if (user.role === 'hod' && payload.status !== 'In cabin' && payload.status !== 'Not in cabin') {
        throw new ApiError('HOD availability status must be "In cabin" or "Not in cabin".', 400);
      }

      const now = new Date();
      const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days expiration

      const { data, error } = await supabase
        .from('availability_updates')
        .insert({
          faculty_id: fac.id,
          day_of_week: payload.day_of_week !== undefined ? payload.day_of_week : null,
          period_number: payload.period_number !== undefined ? payload.period_number : null,
          status: payload.status,
          note: payload.note || null,
          message: payload.note || null,
          is_recurring: payload.is_recurring ?? false,
          starts_at: now.toISOString(),
          expires_at: expires.toISOString(),
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 5. Create Procedure (HOD & Admin)
    if (route === '/procedures') {
      const payload = body as {
        title: string;
        category: string;
        description?: string;
        steps?: string[];
        required_documents?: string[];
        responsible_faculty_id?: string;
      };

      if (!payload.title || !payload.category) {
        throw new ApiError('Procedure title and category are required', 400);
      }

      const { data, error } = await supabase
        .from('procedures')
        .insert({
          title: payload.title.trim(),
          category: payload.category.trim(),
          description: payload.description?.trim() || null,
          steps: payload.steps || [],
          required_documents: payload.required_documents || [],
          responsible_faculty_id: payload.responsible_faculty_id || null,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 6. Upload Document (HOD & Admin)
    if (route === '/documents/upload') {
      const formData = body as FormData;
      const file = formData.get('file') as File;
      const title = String(formData.get('title') || '').trim();
      const category = String(formData.get('category') || '').trim();
      const description = String(formData.get('description') || '').trim() || null;

      if (!file || file.size === 0) throw new ApiError('Please select a non-empty PDF file.', 400);

      const storagePath = `${Date.now()}_${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
      const { error: uploadErr } = await supabase.storage
        .from('documents')
        .upload(storagePath, file, { contentType: file.type || 'application/pdf', upsert: false });
      if (uploadErr) throw new ApiError(`Storage upload failed: ${formatStorageError(uploadErr, 'Upload rejected')}`, 400);

      const { data: doc, error: docErr } = await supabase
        .from('documents')
        .insert({
          title,
          category,
          description,
          original_filename: file.name,
          storage_path: storagePath,
          mime_type: file.type || 'application/pdf',
          file_size_bytes: file.size,
          version: 1,
          is_active: true,
        })
        .select()
        .single();

      if (docErr) {
        await supabase.storage.from('documents').remove([storagePath]);
        throw new ApiError(docErr.message, 400);
      }
      return doc as unknown as T;
    }

    // 7. Upload Timetable PDF (Admin): parse via FastAPI backend + stage entries in Supabase for review
    if (route === '/timetables/upload') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const formData = body as FormData;
      const file = formData.get('file') as File;
      if (!file) throw new ApiError('No timetable PDF provided', 400);
      if (!file.name.toLowerCase().endsWith('.pdf')) {
        throw new ApiError('Only PDF files are supported for timetable extraction.', 400);
      }

      // 7a. Send PDF to FastAPI parser service first so failed parses don't leave empty uploads
      const parserForm = new FormData();
      parserForm.append('file', file);

      let parseRes: Response;
      try {
        parseRes = await fetch(`${TIMETABLE_PARSER_URL}/api/timetable/parse`, {
          method: 'POST',
          body: parserForm,
        });
      } catch {
        throw new ApiError(
          `Could not reach the timetable parser backend at ${TIMETABLE_PARSER_URL}. Start the FastAPI server (uvicorn app.main:app --port 8000) or set VITE_TIMETABLE_PARSER_URL.`,
          503,
        );
      }

      if (!parseRes.ok) {
        let detail = `Timetable parser returned HTTP ${parseRes.status}`;
        try {
          const errBody = (await parseRes.json()) as { detail?: string };
          if (errBody?.detail) detail = errBody.detail;
        } catch {
          // ignore non-JSON error bodies
        }
        throw new ApiError(detail, parseRes.status);
      }

      const parsedJson = (await parseRes.json()) as {
        page_count?: number;
        entry_count?: number;
        entries?: Array<{
          faculty_alias?: string;
          page_number?: number;
          day_of_week?: number;
          period_number?: number;
          start_time?: string;
          end_time?: string;
          class_code?: string;
          course_label?: string;
          room?: string | null;
        }>;
      };

      const parsedEntries = Array.isArray(parsedJson?.entries) ? parsedJson.entries : [];
      if (parsedEntries.length === 0) {
        throw new ApiError('The timetable parser extracted 0 entries from this PDF.', 400);
      }

      // 7b. Resolve parsed faculty aliases (e.g. faculty1, faculty2) to faculty_profiles UUIDs
      const { data: facProfiles, error: facErr } = await supabase
        .from('faculty_profiles')
        .select('id, faculty_id, faculty_alias, email');
      if (facErr) throw new ApiError(`Unable to load faculty profiles: ${facErr.message}`, 500);

      const byAlias = new Map<string, { id: string; alias: string }>();
      const byFacultyCode = new Map<string, { id: string; alias: string }>();
      const byEmailLocal = new Map<string, { id: string; alias: string }>();

      for (const fp of facProfiles || []) {
        const alias = String(fp.faculty_alias || '').trim().toLowerCase();
        const fCode = String(fp.faculty_id || '').trim().toLowerCase();
        const emailLocal = String(fp.email || '').split('@')[0].trim().toLowerCase();
        if (alias) byAlias.set(alias, { id: String(fp.id), alias });
        if (fCode) byFacultyCode.set(fCode, { id: String(fp.id), alias: alias || fCode });
        if (emailLocal) byEmailLocal.set(emailLocal, { id: String(fp.id), alias: alias || emailLocal });
      }

      const matchedEntries: Array<Record<string, unknown>> = [];
      const unmatchedAliases = new Set<string>();
      let skippedCount = 0;

      for (const entry of parsedEntries) {
        const rawAlias = String(entry.faculty_alias || '').trim().toLowerCase();
        const pageNum = Number(entry.page_number);
        const expectedCode = rawAlias.startsWith('faculty')
          ? `fac_${rawAlias.slice('faculty'.length)}`
          : Number.isFinite(pageNum) && pageNum > 0
            ? `fac_${pageNum}`
            : '';

        const match =
          byAlias.get(rawAlias) ||
          byEmailLocal.get(rawAlias) ||
          (expectedCode ? byFacultyCode.get(expectedCode) : undefined) ||
          (rawAlias === 'faculty2' ? byEmailLocal.get('hod') : undefined);

        if (!match) {
          skippedCount += 1;
          if (rawAlias) unmatchedAliases.add(rawAlias);
          continue;
        }

        const dayNum = Number(entry.day_of_week);
        const periodNum = Number(entry.period_number);
        if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 5 || !Number.isInteger(periodNum) || periodNum < 1 || periodNum > 8) {
          skippedCount += 1;
          continue;
        }

        const slotInfo = getPeriodSlot(periodNum);
        const startTime = slotInfo ? slotInfo.start : String(entry.start_time || '09:00').slice(0, 5);
        const endTime = slotInfo ? slotInfo.end : String(entry.end_time || '09:50').slice(0, 5);
        const classCode = String(entry.class_code || '').trim() || null;
        const room = entry.room ? String(entry.room).trim() : null;

        matchedEntries.push({
          faculty_id: match.id,
          faculty_alias: rawAlias || match.alias,
          day_of_week: dayNum,
          period_number: periodNum,
          start_time: startTime,
          end_time: endTime,
          course_label: entry.course_label ? String(entry.course_label).trim() : null,
          class_code: classCode,
          class_name: classCode,
          room,
          room_number: room,
        });
      }

      if (matchedEntries.length === 0) {
        const sample = Array.from(unmatchedAliases).slice(0, 5).join(', ') || 'none';
        throw new ApiError(
          `Extracted ${parsedEntries.length} entries, but none matched existing faculty_profiles aliases (sample: ${sample}). Seed or import faculty with faculty_alias/FAC_N first.`,
          400,
        );
      }

      // 7c. Store PDF in private bucket and save review upload + extracted entries
      const storagePath = `timetable_${Date.now()}_${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
      const { error: uploadErr } = await supabase.storage.from('timetables').upload(storagePath, file);
      if (uploadErr) throw new ApiError(`Storage upload failed: ${uploadErr.message}`, 400);

      const summaryMsg =
        `Extracted ${matchedEntries.length} entries across ${parsedJson.page_count ?? '?'} pages.` +
        (skippedCount > 0
          ? ` (${skippedCount} entries skipped because faculty alias not found in directory: ${Array.from(unmatchedAliases).slice(0, 5).join(', ')}${unmatchedAliases.size > 5 ? '…' : ''})`
          : ' Ready for review and schedule publication.');

      const { data: upload, error: upErr } = await supabase
        .from('timetable_uploads')
        .insert({
          original_filename: file.name,
          storage_path: storagePath,
          status: 'review',
          uploaded_by: user.id,
          entry_count: matchedEntries.length,
          processing_message: summaryMsg,
        })
        .select()
        .single();

      if (upErr || !upload) throw new ApiError(upErr?.message || 'Unable to record timetable upload.', 400);

      const chunkSize = 200;
      for (let i = 0; i < matchedEntries.length; i += chunkSize) {
        const chunk = matchedEntries.slice(i, i + chunkSize).map((row) => ({
          ...row,
          upload_id: upload.id,
        }));
        const { error: insErr } = await supabase.from('timetable_entries').insert(chunk);
        if (insErr) {
          await supabase.from('timetable_uploads').delete().eq('id', upload.id);
          throw new ApiError(`Failed saving extracted timetable entries: ${insErr.message}`, 400);
        }
      }

      return upload as unknown as T;
    }

    // 8. Publish Timetable (Admin)
    if (route.endsWith('/publish')) {
      const id = route.split('/')[2];
      const payload = body as { entries: Record<string, unknown>[] };
      const entriesList = Array.isArray(payload.entries) ? payload.entries : [];

      // Archive previously published uploads using valid status ('rejected' per schema check constraint)
      const { error: prevErr } = await supabase
        .from('timetable_uploads')
        .update({ status: 'rejected' })
        .eq('status', 'published')
        .neq('id', id);
      if (prevErr) throw new ApiError(prevErr.message, 400);

      // Replace reviewed entries for this upload_id (never duplicate rows extracted during upload)
      const { error: delErr } = await supabase
        .from('timetable_entries')
        .delete()
        .eq('upload_id', id);
      if (delErr) throw new ApiError(delErr.message, 400);

      if (entriesList.length > 0) {
        const rows = entriesList.map((e) => {
          const periodNum = e.period_number ? Number(e.period_number) : null;
          const slotInfo = getPeriodSlot(periodNum);
          const classCode = String(e.class_name || e.class_code || '').trim() || null;
          const roomVal = String(e.room_number || e.room || '').trim() || null;
          return {
            upload_id: id,
            faculty_id: e.faculty_id,
            faculty_alias: e.faculty_alias || null,
            day_of_week: Number(e.day_of_week),
            period_number: periodNum,
            start_time: slotInfo ? slotInfo.start : e.start_time,
            end_time: slotInfo ? slotInfo.end : e.end_time,
            course_label: e.course_label || null,
            class_code: classCode,
            class_name: classCode,
            room: roomVal,
            room_number: roomVal,
          };
        });

        const chunkSize = 200;
        for (let i = 0; i < rows.length; i += chunkSize) {
          const { error: insErr } = await supabase
            .from('timetable_entries')
            .insert(rows.slice(i, i + chunkSize));
          if (insErr) throw new ApiError(`Failed saving published entries: ${insErr.message}`, 400);
        }
      }

      // Mark this upload published and update entry_count
      const { error: upErr } = await supabase
        .from('timetable_uploads')
        .update({ status: 'published', entry_count: entriesList.length })
        .eq('id', id);

      if (upErr) throw new ApiError(upErr.message, 400);

      return { id, status: 'published' } as unknown as T;
    }

    // 9. Assign Batch Coordinator (HOD & Admin) with History Tracking
    if (route === '/hod/assign-year-coordinator' || route === '/hod/assign-batch-coordinator') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }
      const { batch, year_scope, faculty_id } = body as { batch?: number; year_scope?: number; faculty_id: string };
      const batchScope = parseBatchScope(batch ?? year_scope);
      if (!batchScope || !faculty_id) throw new ApiError('Batch and faculty are required', 400);

      // Find or create responsibility for Batch Coordinator
      const respName = `${batchScope} Batch Coordinator`;
      let respId: string;

      const { data: existingResp } = await supabase
        .from('responsibilities')
        .select('id, name, role_name')
        .eq('year_scope', batchScope)
        .eq('is_year_coordinator', true)
        .maybeSingle();

      if (existingResp) {
        respId = existingResp.id;
      } else {
        const { data: newResp, error: rErr } = await supabase
          .from('responsibilities')
          .insert({
            name: respName,
            role_name: respName,
            description: `Coordinates academic operations and student support for ${batchScope} Batch CSE.`,
            year_scope: batchScope,
            is_year_coordinator: true,
            is_custom_role: false,
            is_active: true,
          })
          .select()
          .single();
        if (rErr) throw new ApiError(rErr.message, 400);
        respId = newResp.id;
      }

      // Check current active assignment for reassignment history
      const { data: currAssignments } = await supabase
        .from('faculty_responsibilities')
        .select('id, faculty_id, faculty:faculty_profiles(id, full_name)')
        .eq('responsibility_id', respId);

      const oldAssign = currAssignments?.[0];
      const oldFacId = oldAssign?.faculty_id;
      const oldFac = (Array.isArray(oldAssign?.faculty) ? oldAssign?.faculty[0] : oldAssign?.faculty) as unknown as RecordItem | undefined;
      const oldFacName = oldFac?.full_name ? String(oldFac.full_name) : 'Unassigned';

      const { data: newFac } = await supabase
        .from('faculty_profiles')
        .select('id, full_name')
        .eq('id', faculty_id)
        .single();
      const newFacName = newFac?.full_name || 'Faculty';

      if (oldFacId && oldFacId !== faculty_id) {
        await supabase.from('responsibility_history').insert({
          responsibility_id: respId,
          role_name: respName,
          old_faculty_id: oldFacId,
          old_faculty_name: oldFacName,
          new_faculty_id: faculty_id,
          new_faculty_name: newFacName,
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });
      }

      // Deactivate prior assignments for this coordinator role
      await supabase
        .from('faculty_responsibilities')
        .delete()
        .eq('responsibility_id', respId);

      // Assign new faculty
      const { data: assignment, error: aErr } = await supabase
        .from('faculty_responsibilities')
        .insert({
          faculty_id,
          responsibility_id: respId,
        })
        .select()
        .single();

      if (aErr) throw new ApiError(aErr.message, 400);
      return assignment as unknown as T;
    }

    // 9b. Create Custom In-Charge Role (HOD & Admin)
    if (route === '/hod/create-in-charge-role') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }
      const { role_name, description, year_scope, faculty_id } = body as {
        role_name: string;
        description?: string;
        year_scope?: number | null;
        faculty_id?: string;
      };
      if (!role_name?.trim()) throw new ApiError('Role name is required', 400);

      const trimmedName = role_name.trim();
      const batchScope = parseBatchScope(year_scope);
      const { data: resp, error: rErr } = await supabase
        .from('responsibilities')
        .insert({
          name: trimmedName,
          role_name: trimmedName,
          description: description?.trim() || `Department academic in-charge for ${trimmedName}`,
          year_scope: batchScope,
          is_year_coordinator: false,
          is_custom_role: true,
          is_active: true,
        })
        .select()
        .single();

      if (rErr) throw new ApiError(rErr.message, 400);

      if (faculty_id) {
        const { data: fac } = await supabase
          .from('faculty_profiles')
          .select('full_name')
          .eq('id', faculty_id)
          .single();

        await supabase.from('faculty_responsibilities').insert({
          faculty_id,
          responsibility_id: resp.id,
        });

        // Record initial assignment
        await supabase.from('responsibility_history').insert({
          responsibility_id: resp.id,
          role_name: trimmedName,
          old_faculty_id: null,
          old_faculty_name: 'None (New role)',
          new_faculty_id: faculty_id,
          new_faculty_name: fac?.full_name || 'Faculty',
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });
      }

      return resp as unknown as T;
    }

    // 9c. Assign / Reassign ANY In-Charge Role (HOD & Admin) with History
    if (route === '/hod/assign-in-charge') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }
      const { responsibility_id, faculty_id } = body as { responsibility_id: string; faculty_id: string };
      if (!responsibility_id || !faculty_id) throw new ApiError('Responsibility and faculty are required', 400);

      const { data: resp } = await supabase
        .from('responsibilities')
        .select('id, name, role_name')
        .eq('id', responsibility_id)
        .single();
      if (!resp) throw new ApiError('Responsibility role not found', 404);
      const roleTitle = resp.role_name || resp.name;

      const { data: currAssignments } = await supabase
        .from('faculty_responsibilities')
        .select('id, faculty_id, faculty:faculty_profiles(id, full_name)')
        .eq('responsibility_id', responsibility_id);

      const oldAssign = currAssignments?.[0];
      const oldFacId = oldAssign?.faculty_id;
      const oldFac = (Array.isArray(oldAssign?.faculty) ? oldAssign?.faculty[0] : oldAssign?.faculty) as unknown as RecordItem | undefined;
      const oldFacName = oldFac?.full_name ? String(oldFac.full_name) : 'Unassigned';

      const { data: newFac } = await supabase
        .from('faculty_profiles')
        .select('id, full_name')
        .eq('id', faculty_id)
        .single();
      const newFacName = newFac?.full_name || 'Faculty';

      // Log history if reassigning from an existing faculty member
      if (oldFacId && oldFacId !== faculty_id) {
        await supabase.from('responsibility_history').insert({
          responsibility_id,
          role_name: roleTitle,
          old_faculty_id: oldFacId,
          old_faculty_name: oldFacName,
          new_faculty_id: faculty_id,
          new_faculty_name: newFacName,
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });
      }

      // Remove previous assignment
      await supabase
        .from('faculty_responsibilities')
        .delete()
        .eq('responsibility_id', responsibility_id);

      // Insert new assignment
      const { data: newAssignment, error: aErr } = await supabase
        .from('faculty_responsibilities')
        .insert({
          faculty_id,
          responsibility_id,
        })
        .select()
        .single();

      if (aErr) throw new ApiError(aErr.message, 400);
      return newAssignment as unknown as T;
    }

    // 9d. Remove In-Charge Role Assignment (HOD & Admin) with History
    if (route === '/hod/remove-in-charge') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }
      const { responsibility_id } = body as { responsibility_id: string };
      if (!responsibility_id) throw new ApiError('Responsibility ID is required', 400);

      const { data: resp } = await supabase
        .from('responsibilities')
        .select('id, name, role_name')
        .eq('id', responsibility_id)
        .single();
      if (!resp) throw new ApiError('Responsibility role not found', 404);
      const roleTitle = resp.role_name || resp.name;

      const { data: currAssignments } = await supabase
        .from('faculty_responsibilities')
        .select('id, faculty_id, faculty:faculty_profiles(id, full_name)')
        .eq('responsibility_id', responsibility_id);

      const current = currAssignments?.[0];
      if (current) {
        const curFac = (Array.isArray(current.faculty) ? current.faculty[0] : current.faculty) as unknown as RecordItem | undefined;
        await supabase.from('responsibility_history').insert({
          responsibility_id,
          role_name: roleTitle,
          old_faculty_id: current.faculty_id,
          old_faculty_name: curFac?.full_name ? String(curFac.full_name) : 'Faculty',
          new_faculty_id: null,
          new_faculty_name: 'Unassigned',
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });

        await supabase
          .from('faculty_responsibilities')
          .delete()
          .eq('responsibility_id', responsibility_id);
      }

      return { success: true } as unknown as T;
    }

    // 9e. Delete / Deactivate Custom In-Charge Role (HOD & Admin)
    if (route === '/hod/delete-in-charge-role') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }
      const { responsibility_id } = body as { responsibility_id: string };
      if (!responsibility_id) throw new ApiError('Responsibility ID is required', 400);

      await supabase.from('faculty_responsibilities').delete().eq('responsibility_id', responsibility_id);
      const { error } = await supabase.from('responsibilities').update({ is_active: false }).eq('id', responsibility_id);
      if (error) throw new ApiError(error.message, 400);
      return { success: true } as unknown as T;
    }

    // 9f. Assign / Reassign Section Class Coordinator (HOD & Admin, max 2 sections per faculty) with History
    if (route === '/class-coordinators/assign') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      const { class_code, faculty_id } = (body || {}) as { class_code?: string; faculty_id?: string };
      const sectionCode = (class_code || '').trim().toUpperCase();
      if (!sectionCode || !/^[0-9]{2}[A-Za-z0-9]+$/.test(sectionCode)) {
        throw new ApiError('Valid section class code (e.g. 24S01) is required.', 400);
      }
      if (!faculty_id) {
        throw new ApiError('Faculty selection is required.', 400);
      }

      // Check existing assignments for this faculty (max 2 sections per faculty)
      const { data: facSections, error: cntErr } = await supabase
        .from('class_coordinators')
        .select('id, class_code')
        .eq('faculty_id', faculty_id);
      if (cntErr) throw new ApiError(cntErr.message, 500);

      const otherSections = (facSections || []).filter(
        (r) => String(r.class_code || '').trim().toUpperCase() !== sectionCode,
      );
      if (otherSections.length >= 2) {
        throw new ApiError(
          `This faculty member already coordinates 2 sections (${otherSections.map((r) => r.class_code).join(', ')}). A faculty member can coordinate at most 2 sections.`,
          400,
        );
      }

      const [{ data: existingCoord }, { data: newFac, error: facErr }] = await Promise.all([
        supabase
          .from('class_coordinators')
          .select('id, faculty_id, faculty:faculty_profiles(id, full_name)')
          .ilike('class_code', sectionCode)
          .maybeSingle(),
        supabase
          .from('faculty_profiles')
          .select('id, full_name')
          .eq('id', faculty_id)
          .single(),
      ]);

      if (facErr || !newFac) {
        throw new ApiError('Selected faculty member was not found.', 404);
      }

      const oldFacId = existingCoord?.faculty_id ? String(existingCoord.faculty_id) : null;
      const oldFac = (Array.isArray(existingCoord?.faculty) ? existingCoord?.faculty[0] : existingCoord?.faculty) as unknown as RecordItem | undefined;
      const oldFacName = oldFac?.full_name ? String(oldFac.full_name) : 'Unassigned';
      const newFacName = String(newFac.full_name || 'Faculty');

      const { data: saved, error: upsertErr } = await supabase
        .from('class_coordinators')
        .upsert(
          {
            class_code: sectionCode,
            faculty_id,
            assigned_by: user.id,
            assigned_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'class_code' },
        )
        .select()
        .single();

      if (upsertErr) throw new ApiError(upsertErr.message, 400);

      if (oldFacId !== faculty_id) {
        await supabase.from('class_coordinator_history').insert({
          class_code: sectionCode,
          old_faculty_id: oldFacId,
          old_faculty_name: oldFacName,
          new_faculty_id: faculty_id,
          new_faculty_name: newFacName,
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });
      }

      return saved as unknown as T;
    }

    // 9g. Remove Section Class Coordinator (HOD & Admin) with History
    if (route === '/class-coordinators/remove') {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      const { class_code } = (body || {}) as { class_code?: string };
      const sectionCode = (class_code || '').trim().toUpperCase();
      if (!sectionCode) throw new ApiError('class_code is required.', 400);

      const { data: existingCoord } = await supabase
        .from('class_coordinators')
        .select('id, faculty_id, faculty:faculty_profiles(id, full_name)')
        .ilike('class_code', sectionCode)
        .maybeSingle();

      if (existingCoord) {
        const oldFac = (Array.isArray(existingCoord.faculty) ? existingCoord.faculty[0] : existingCoord.faculty) as unknown as RecordItem | undefined;
        await supabase.from('class_coordinator_history').insert({
          class_code: sectionCode,
          old_faculty_id: existingCoord.faculty_id,
          old_faculty_name: oldFac?.full_name ? String(oldFac.full_name) : 'Faculty',
          new_faculty_id: null,
          new_faculty_name: 'Unassigned',
          changed_by: user.id,
          changed_at: new Date().toISOString(),
        });

        const { error: delErr } = await supabase
          .from('class_coordinators')
          .delete()
          .eq('id', existingCoord.id);
        if (delErr) throw new ApiError(delErr.message, 400);
      }

      return { success: true } as unknown as T;
    }

    // 10. AI Assistant Chat (Pure RAG over live verified Supabase records — Student Login Only)
    if (route === '/chat') {
      const { question } = (body as { question: string }) || {};
      if (!question?.trim()) throw new ApiError('Question required', 400);

      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'student') {
        throw new ApiError('Campus Assistant is available for student accounts only.', 403);
      }
      const response = await runPureRagChat({
        question: question.trim(),
        user,
      });
      return response as unknown as T;
    }

    // 10. Admin creates single staff/faculty/hod/admin account (initial password = faculty_id for faculty/hod)
    if (route === '/faculty') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const payload = body as {
        faculty_id?: string;
        alias_or_email: string;
        display_name: string;
        role?: UserRole;
        designation?: string;
        cabin?: string;
        phone?: string;
        office_hours?: string;
      };

      const targetRole: UserRole =
        payload.role === 'hod' || payload.role === 'admin' || payload.role === 'faculty'
          ? payload.role
          : 'faculty';

      const aliasOrEmail = (payload.alias_or_email || '').trim().toLowerCase();
      if (!aliasOrEmail || /\s/.test(aliasOrEmail)) {
        throw new ApiError('Valid alias or email without spaces is required', 400);
      }
      const isEmail = aliasOrEmail.includes('@');
      if (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aliasOrEmail)) {
        throw new ApiError('Invalid email format', 400);
      }
      const alias = (isEmail ? aliasOrEmail.split('@')[0] : aliasOrEmail).trim().toLowerCase();
      if (!isEmail && !/^[a-z0-9._-]+$/i.test(alias)) {
        throw new ApiError('Alias may only contain letters, digits, dots, underscores, or hyphens', 400);
      }
      const email = isEmail ? aliasOrEmail : `${alias}@kare.ac.in`;

      const facultyId = (payload.faculty_id || '').trim();
      if (targetRole !== 'admin') {
        if (!facultyId || /\s/.test(facultyId) || !/^[A-Za-z0-9_-]+$/.test(facultyId)) {
          throw new ApiError('Faculty ID is required and may only contain letters, digits, underscores, or hyphens (no spaces).', 400);
        }
        if (facultyId.length < 6) {
          throw new ApiError('Faculty ID must be at least 6 characters so it can be used as the initial password.', 400);
        }
      }

      const displayName = (payload.display_name || '').trim();
      if (!displayName) throw new ApiError('Display name is required', 400);

      // Guard before Auth creation: refuse colliding with an existing profile or faculty/hod record
      const { data: existingProf } = await supabase
        .from('profiles')
        .select('id, email')
        .ilike('email', email)
        .maybeSingle();
      if (existingProf) {
        throw new ApiError(`Account already exists for ${email}. Use Reset password in Management if needed.`, 409);
      }

      if (targetRole === 'faculty' || targetRole === 'hod') {
        const { data: existingFac } = await supabase
          .from('faculty_profiles')
          .select('id, user_id, faculty_id, email, full_name')
          .or(`faculty_id.ilike.${facultyId},faculty_alias.eq.${alias},email.ilike.${email}`)
          .maybeSingle();

        if (existingFac) {
          throw new ApiError(
            `Faculty record already exists (${existingFac.faculty_id} · ${existingFac.email || 'no email'}). Edit the existing record or use Reset password in Management instead.`,
            409,
          );
        }
      }

      const initialPassword = targetRole === 'admin' ? generateClientPassword() : facultyId;
      const authRes = await provisionAuthUsersViaEdge(
        [{ email, password: initialPassword, role: targetRole, display_name: displayName }],
        { allowExisting: false },
      );
      const authItem = authRes.results.find((r) => r.email === email);

      if (authRes.warning || !authItem || authItem.status !== 'created' || !authItem.user_id) {
        throw new ApiError(
          authItem?.error || authRes.warning || `Could not provision confirmed Auth login for ${email}.`,
          authItem?.error?.includes('already exists') ? 409 : 400,
        );
      }

      if (targetRole === 'admin') {
        return {
          id: authItem.user_id,
          email,
          role: 'admin',
          display_name: displayName,
          credentials: [{ email, password: authItem.password || initialPassword, role: 'admin' }],
        } as unknown as T;
      }

      const { data, error } = await supabase
        .from('faculty_profiles')
        .insert({
          user_id: authItem.user_id,
          faculty_id: facultyId,
          faculty_alias: alias,
          full_name: displayName,
          email,
          designation: payload.designation?.trim() || (targetRole === 'hod' ? 'Head of Department' : 'Faculty'),
          cabin: payload.cabin?.trim() || null,
          phone: payload.phone?.trim() || null,
          office_hours: payload.office_hours?.trim() || null,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return {
        ...data,
        credentials: [{ email, password: authItem.password || initialPassword, role: targetRole }],
      } as unknown as T;
    }

    // 11. Admin creates single student (auto email {reg}@kare.ac.in, initial password = register_number)
    if (route === '/students') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const payload = body as {
        register_number: string;
        name: string;
        class_code: string;
        year?: number | string;
        phone?: string;
        parent_name?: string;
        parent_phone?: string;
        address?: string;
      };

      const regNo = (payload.register_number || '').trim();
      if (!regNo || /\s/.test(regNo) || !/^[A-Za-z0-9_-]+$/.test(regNo)) {
        throw new ApiError('Register number must contain only letters, digits, underscores, or hyphens (no spaces).', 400);
      }
      if (regNo.length < 6) {
        throw new ApiError('Register number must be at least 6 characters so it meets the minimum password length.', 400);
      }
      const studentName = (payload.name || '').trim();
      if (!studentName) throw new ApiError('Student name is required', 400);
      const classCode = (payload.class_code || '').trim().toUpperCase();
      if (!classCode || !/^[0-9]{2}[A-Za-z0-9]+$/.test(classCode)) {
        throw new ApiError('Valid class_code with batch prefix (e.g. 24S01) is required', 400);
      }
      const calculatedYear = resolveStudentBatchInfo(classCode, payload.year).year;
      const email = `${regNo.toLowerCase()}@kare.ac.in`;

      const [{ data: existingStu }, { data: existingProf }] = await Promise.all([
        supabase
          .from('student_profiles')
          .select('id, user_id, register_number')
          .or(`student_id.eq.${regNo},register_number.eq.${regNo}`)
          .maybeSingle(),
        supabase
          .from('profiles')
          .select('id, email')
          .ilike('email', email)
          .maybeSingle(),
      ]);

      if (existingStu || existingProf) {
        throw new ApiError(
          `Account already exists for ${regNo} (${email}). Use Reset password in Management if needed.`,
          409,
        );
      }

      const authRes = await provisionAuthUsersViaEdge(
        [{ email, password: regNo, role: 'student', display_name: studentName, register_number: regNo }],
        { allowExisting: false },
      );
      const authItem = authRes.results.find((r) => r.email === email);

      if (authRes.warning || !authItem || authItem.status !== 'created' || !authItem.user_id) {
        throw new ApiError(
          authItem?.error || authRes.warning || `Could not provision confirmed Auth login for ${email}.`,
          authItem?.error?.includes('already exists') ? 409 : 400,
        );
      }

      const { data, error } = await supabase
        .from('student_profiles')
        .insert({
          user_id: authItem.user_id,
          student_id: regNo,
          register_number: regNo,
          class_code: classCode,
          section: classCode,
          year: calculatedYear,
          phone: payload.phone?.trim() || null,
          parent_name: payload.parent_name?.trim() || null,
          parent_phone: payload.parent_phone?.trim() || null,
          address: payload.address?.trim() || null,
        })
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return {
        ...data,
        credentials: [{ email, password: regNo, role: 'student' }],
      } as unknown as T;
    }

    // 12. Admin bulk import faculty (initial password = faculty_id; ignores existing accounts without failing the rest of the CSV)
    if (route === '/bulk-import/faculty') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const rows = body as Array<{
        faculty_id: string;
        alias_or_email: string;
        display_name: string;
        designation?: string;
        cabin?: string;
        phone?: string;
        office_hours?: string;
      }>;

      if (!Array.isArray(rows) || rows.length === 0) {
        throw new ApiError('No rows provided for import', 400);
      }

      const prepared = rows.map((row) => {
        const aliasOrEmail = (row.alias_or_email || '').trim().toLowerCase();
        const isEmail = aliasOrEmail.includes('@');
        const alias = (isEmail ? aliasOrEmail.split('@')[0] : aliasOrEmail).trim().toLowerCase();
        const email = isEmail ? aliasOrEmail : `${alias}@kare.ac.in`;
        const facultyId = (row.faculty_id || '').trim();
        const displayName = (row.display_name || alias).trim();
        return { row, alias, email, facultyId, displayName, password: facultyId };
      });

      const { data: existingFacRows } = await supabase
        .from('faculty_profiles')
        .select('faculty_id, faculty_alias, email');
      const existingFacKeys = new Set<string>();
      (existingFacRows || []).forEach((f) => {
        if (f.faculty_id) existingFacKeys.add(String(f.faculty_id).toUpperCase());
        if (f.faculty_alias) existingFacKeys.add(String(f.faculty_alias).toLowerCase());
        if (f.email) existingFacKeys.add(String(f.email).toLowerCase());
      });

      const toProvision: typeof prepared = [];
      const rowErrors: Array<{ email: string; error: string }> = [];
      let skippedCount = 0;

      for (const item of prepared) {
        if (!item.facultyId || item.facultyId.length < 6 || /\s/.test(item.facultyId)) {
          rowErrors.push({
            email: item.email || item.facultyId || '—',
            error: 'faculty_id must be at least 6 characters with no spaces (used as initial password).',
          });
          continue;
        }
        if (
          existingFacKeys.has(item.facultyId.toUpperCase())
          || existingFacKeys.has(item.alias)
          || existingFacKeys.has(item.email)
        ) {
          skippedCount++;
          rowErrors.push({ email: item.email, error: 'Account already exists — ignored.' });
          continue;
        }
        toProvision.push(item);
      }

      const authRes = toProvision.length > 0
        ? await provisionAuthUsersViaEdge(
            toProvision.map((p) => ({ email: p.email, password: p.password, role: 'faculty', display_name: p.displayName })),
            { ignoreExisting: true },
          )
        : { results: [] as AuthProvisionResult[] };
      const authByEmail = new Map(authRes.results.map((r) => [r.email, r]));

      let count = 0;
      for (const item of toProvision) {
        const authItem = authByEmail.get(item.email);
        if (authItem?.status === 'skipped_existing') {
          skippedCount++;
          rowErrors.push({ email: item.email, error: authItem.error || 'Account already exists — ignored.' });
          continue;
        }
        if (authItem?.status === 'error') {
          rowErrors.push({ email: item.email, error: authItem.error || 'Auth provisioning error' });
          continue;
        }
        if (!authItem?.user_id || authItem.status !== 'created') {
          rowErrors.push({ email: item.email, error: authRes.warning || 'No Auth user_id returned' });
          continue;
        }

        const { error: insErr } = await supabase.from('faculty_profiles').insert({
          user_id: authItem.user_id,
          faculty_id: item.facultyId,
          faculty_alias: item.alias,
          full_name: item.displayName,
          email: item.email,
          designation: item.row.designation?.trim() || 'Faculty',
          cabin: item.row.cabin?.trim() || null,
          phone: item.row.phone?.trim() || null,
          office_hours: item.row.office_hours?.trim() || null,
          is_active: true,
        });
        if (insErr) {
          rowErrors.push({ email: item.email, error: insErr.message });
          continue;
        }
        count++;
      }

      const createdCredentials = authRes.results
        .filter((r) => r.status === 'created' && r.password)
        .map((r) => ({ email: r.email, password: r.password!, role: 'faculty' }));

      return {
        count,
        skippedCount,
        credentials: createdCredentials,
        rowErrors,
        auth_warning: authRes.warning,
      } as unknown as T;
    }

    // 13. Admin bulk import students (ignores existing accounts without failing the rest of the CSV)
    if (route === '/bulk-import/students') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const rows = body as Array<{
        register_number: string;
        name: string;
        class_code: string;
        year: number | string;
        phone?: string;
        parent_name?: string;
        parent_phone?: string;
        address?: string;
      }>;

      if (!Array.isArray(rows) || rows.length === 0) {
        throw new ApiError('No rows provided for import', 400);
      }

      const prepared = rows.map((row) => {
        const regNo = (row.register_number || '').trim();
        const classCode = (row.class_code || '').trim().toUpperCase();
        const yearNum = resolveStudentBatchInfo(classCode, row.year).year;
        const email = `${regNo.toLowerCase()}@kare.ac.in`;
        const displayName = (row.name || regNo).trim();
        const phone = (row.phone || '').trim() || null;
        const parentName = (row.parent_name || '').trim() || null;
        const parentPhone = (row.parent_phone || '').trim() || null;
        const address = (row.address || '').trim() || null;
        return { regNo, classCode, yearNum, email, displayName, phone, parentName, parentPhone, address };
      });

      const { data: existingStuRows } = await supabase
        .from('student_profiles')
        .select('student_id, register_number');
      const existingRegSet = new Set<string>();
      (existingStuRows || []).forEach((s) => {
        if (s.student_id) existingRegSet.add(String(s.student_id).toLowerCase());
        if (s.register_number) existingRegSet.add(String(s.register_number).toLowerCase());
      });

      const toProvision: typeof prepared = [];
      const rowErrors: Array<{ email: string; error: string }> = [];
      let skippedCount = 0;

      for (const item of prepared) {
        if (!item.regNo || item.regNo.length < 6 || /\s/.test(item.regNo)) {
          rowErrors.push({
            email: item.email || item.regNo,
            error: 'Register number must be at least 6 characters with no spaces.',
          });
          continue;
        }
        if (existingRegSet.has(item.regNo.toLowerCase())) {
          skippedCount++;
          rowErrors.push({ email: item.email, error: 'Account already exists — ignored.' });
          continue;
        }
        toProvision.push(item);
      }

      const authRes = toProvision.length > 0
        ? await provisionAuthUsersViaEdge(
            toProvision.map((p) => ({
              email: p.email,
              password: p.regNo,
              role: 'student',
              display_name: p.displayName,
              register_number: p.regNo,
            })),
            { ignoreExisting: true },
          )
        : { results: [] as AuthProvisionResult[] };
      const authByEmail = new Map(authRes.results.map((r) => [r.email, r]));

      let count = 0;
      for (const item of toProvision) {
        const authItem = authByEmail.get(item.email);
        if (authItem?.status === 'skipped_existing') {
          skippedCount++;
          rowErrors.push({ email: item.email, error: authItem.error || 'Account already exists — ignored.' });
          continue;
        }
        if (authItem?.status === 'error') {
          rowErrors.push({ email: item.email, error: authItem.error || 'Auth provisioning error' });
          continue;
        }
        if (!authItem?.user_id || authItem.status !== 'created') {
          rowErrors.push({ email: item.email, error: authRes.warning || 'No Auth user_id returned' });
          continue;
        }

        const { error: insErr } = await supabase.from('student_profiles').insert({
          user_id: authItem.user_id,
          student_id: item.regNo,
          register_number: item.regNo,
          class_code: item.classCode,
          section: item.classCode,
          year: item.yearNum,
          phone: item.phone,
          parent_name: item.parentName,
          parent_phone: item.parentPhone,
          address: item.address,
        });
        if (insErr) {
          rowErrors.push({ email: item.email, error: insErr.message });
          continue;
        }
        count++;
      }

      const createdCredentials = authRes.results
        .filter((r) => r.status === 'created' && r.password)
        .map((r) => ({ email: r.email, password: r.password!, role: 'student' }));

      return {
        count,
        skippedCount,
        credentials: createdCredentials,
        rowErrors,
        auth_warning: authRes.warning,
      } as unknown as T;
    }

    // 14. Admin creates single confirmed Auth account (/app/admin) without ever hijacking existing profile links
    if (route === '/admin/create-user') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const payload = body as {
        email: string;
        password: string;
        role: UserRole;
        display_name: string;
        register_number?: string;
        faculty_id?: string;
        cabin?: string;
        class_code?: string;
      };

      const targetEmail = String(payload.email || '').trim().toLowerCase();
      const targetPassword = String(payload.password ?? '');
      const displayName = String(payload.display_name || targetEmail).trim();
      const trimmedFacId = String(payload.faculty_id || '').trim();
      const regNo = String(payload.register_number || '').trim();

      if (!targetEmail || !targetPassword) throw new ApiError('Email and password are required', 400);

      // Guard BEFORE creating any Auth user so we never silently repoint an existing faculty/student link
      let existingUnlinkedFacId: string | null = null;
      let existingUnlinkedStuId: string | null = null;

      if (payload.role === 'faculty' || payload.role === 'hod') {
        if (trimmedFacId) {
          const { data: facById } = await supabase
            .from('faculty_profiles')
            .select('id, user_id, faculty_id, full_name, email')
            .ilike('faculty_id', trimmedFacId)
            .maybeSingle();

          if (facById) {
            if (facById.user_id) {
              throw new ApiError(
                `Faculty ID "${facById.faculty_id}" (${facById.full_name} / ${facById.email || 'no email'}) is already linked to another login account. Leave Faculty ID blank or enter a new Faculty ID.`,
                409,
              );
            }
            if (facById.email && facById.email.toLowerCase() !== targetEmail) {
              throw new ApiError(
                `Faculty ID "${facById.faculty_id}" belongs to ${facById.email}, which does not match ${targetEmail}.`,
                409,
              );
            }
            existingUnlinkedFacId = facById.id;
          }
        }

        const { data: facByEmail } = await supabase
          .from('faculty_profiles')
          .select('id, user_id, faculty_id')
          .ilike('email', targetEmail)
          .maybeSingle();

        if (facByEmail) {
          if (facByEmail.user_id) {
            throw new ApiError(
              `A faculty profile for ${targetEmail} (${facByEmail.faculty_id}) already exists and is linked. Use Reset password instead.`,
              409,
            );
          }
          existingUnlinkedFacId = existingUnlinkedFacId || facByEmail.id;
        }
      } else if (payload.role === 'student' && regNo) {
        const { data: stuByReg } = await supabase
          .from('student_profiles')
          .select('id, user_id, register_number')
          .or(`student_id.eq.${regNo},register_number.eq.${regNo}`)
          .maybeSingle();

        if (stuByReg) {
          if (stuByReg.user_id) {
            throw new ApiError(
              `Student register number ${regNo} is already linked to an Auth account. Use Reset password instead.`,
              409,
            );
          }
          existingUnlinkedStuId = stuByReg.id;
        }
      }

      const authRes = await provisionAuthUsersViaEdge(
        [
          {
            email: targetEmail,
            password: targetPassword,
            role: payload.role,
            display_name: displayName,
            register_number: regNo || undefined,
          },
        ],
        { allowExisting: false },
      );

      if (authRes.warning) throw new ApiError(authRes.warning, 400);
      const item = authRes.results[0];
      if (!item || item.status !== 'created' || !item.user_id) {
        throw new ApiError(item?.error || 'Failed to provision Auth user', 400);
      }

      if (payload.role === 'faculty' || payload.role === 'hod') {
        const emailPrefix = targetEmail.split('@')[0];
        const safeFacId = trimmedFacId
          ? (trimmedFacId.toUpperCase().startsWith('FAC_') ? trimmedFacId.toUpperCase() : trimmedFacId)
          : `FAC_${emailPrefix}`;

        if (existingUnlinkedFacId) {
          await supabase
            .from('faculty_profiles')
            .update({
              user_id: item.user_id,
              cabin: payload.cabin?.trim() || null,
            })
            .eq('id', existingUnlinkedFacId)
            .is('user_id', null);
        } else {
          await supabase.from('faculty_profiles').insert({
            user_id: item.user_id,
            faculty_id: safeFacId,
            faculty_alias: emailPrefix,
            full_name: displayName,
            email: targetEmail,
            designation: payload.role === 'hod' ? 'Head of Department' : 'Faculty',
            cabin: payload.cabin?.trim() || null,
            is_active: true,
          });
        }
      } else if (payload.role === 'student') {
        const normalizedClassCode = (payload.class_code || '').trim().toUpperCase();
        const calculatedYear = normalizedClassCode ? resolveStudentBatchInfo(normalizedClassCode).year : null;
        if (existingUnlinkedStuId) {
          await supabase
            .from('student_profiles')
            .update({
              user_id: item.user_id,
              class_code: normalizedClassCode || null,
              section: normalizedClassCode || null,
              year: calculatedYear,
            })
            .eq('id', existingUnlinkedStuId)
            .is('user_id', null);
        } else {
          await supabase.from('student_profiles').insert({
            user_id: item.user_id,
            student_id: regNo || null,
            register_number: regNo || null,
            class_code: normalizedClassCode || null,
            section: normalizedClassCode || null,
            year: calculatedYear,
          });
        }
      }

      return { user_id: item.user_id, email: targetEmail, status: item.status } as unknown as T;
    }

    // 15. Admin bulk deactivate / activate / delete selected user accounts (/app/admin)
    if (route === '/users/bulk-deactivate') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const { user_ids } = (body as { user_ids?: string[] }) || {};
      const targetIds = Array.from(new Set((user_ids || []).map(String))).filter((id) => id && id !== user.id);
      if (targetIds.length === 0) {
        throw new ApiError('Select at least one other account to deactivate.', 400);
      }

      const updatedRows = await setProfilesActiveStatus(targetIds, false, false);
      if (updatedRows.length === 0) {
        throw new ApiError('Unable to deactivate selected accounts (permission denied or rows missing).', 403);
      }

      return { count: updatedRows.length } as unknown as T;
    }

    if (route === '/users/bulk-delete') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const { user_ids } = (body as { user_ids?: string[] }) || {};
      const targetIds = Array.from(new Set((user_ids || []).map(String))).filter((id) => id && id !== user.id);
      if (targetIds.length === 0) {
        throw new ApiError('Select at least one other account to delete.', 400);
      }

      const res = await deleteUserAccounts(targetIds);
      return res as unknown as T;
    }

    // 16. Admin resets an existing user's Auth password via admin-create-users Edge Function
    if (route === '/admin/reset-password') {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const payload = body as {
        email: string;
        role?: UserRole;
        display_name?: string;
        password?: string;
      };
      const targetEmail = String(payload.email || '').trim().toLowerCase();
      if (!targetEmail) throw new ApiError('Account email is required', 400);

      const nextPassword = payload.password && payload.password.length > 0
        ? payload.password
        : generateClientPassword();

      const authRes = await provisionAuthUsersViaEdge([
        {
          email: targetEmail,
          password: nextPassword,
          role: payload.role || 'student',
          display_name: String(payload.display_name || targetEmail.split('@')[0]).trim(),
          reset_password: true,
        },
      ]);

      if (authRes.warning) throw new ApiError(authRes.warning, 400);
      const item = authRes.results[0];
      if (!item || item.status === 'error') {
        throw new ApiError(item?.error || 'Failed to reset account password.', 400);
      }

      return { email: targetEmail, password: nextPassword, status: item.status } as unknown as T;
    }

    throw new ApiError(`Endpoint POST ${path} not implemented`, 404);
  },

  async patch<T>(path: string, body: unknown): Promise<T> {
    const route = path.split('?')[0];

    // 1a. Admin updates faculty profile (cabin, designation, phone, office_hours, display_name)
    if (route.startsWith('/faculty/') && !route.endsWith('/availability') && !route.endsWith('/my-profile')) {
      const id = route.replace('/faculty/', '');
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const payload = body as Record<string, unknown>;
      const updateData: Record<string, unknown> = {};
      if (payload.cabin !== undefined) updateData.cabin = payload.cabin || null;
      if (payload.designation !== undefined) updateData.designation = payload.designation || null;
      if (payload.phone !== undefined) updateData.phone = payload.phone || null;
      if (payload.office_hours !== undefined) updateData.office_hours = payload.office_hours || null;
      if (payload.full_name !== undefined || payload.display_name !== undefined) {
        updateData.full_name = payload.full_name || payload.display_name;
      }

      const { data: updatedFac, error: facErr } = await supabase
        .from('faculty_profiles')
        .update(updateData)
        .eq('id', id)
        .select()
        .single();

      if (facErr) throw new ApiError(facErr.message, 400);

      const newName = payload.full_name || payload.display_name;
      if (newName && updatedFac.user_id) {
        await supabase
          .from('profiles')
          .update({ display_name: String(newName) })
          .eq('id', updatedFac.user_id);
      }

      return updatedFac as unknown as T;
    }

    // 1b. Admin or Faculty Class Coordinator updates student details
    if (route.startsWith('/students/')) {
      const id = route.replace('/students/', '').trim();
      if (!id) throw new ApiError('Student ID is required', 400);

      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'admin' && user.role !== 'faculty')) {
        throw new ApiError('Only administrators or assigned faculty class coordinators can update student records.', 403);
      }

      const { data: existingStu, error: fetchErr } = await supabase
        .from('student_profiles')
        .select('id, user_id, student_id, register_number, class_code, section, year')
        .eq('id', id)
        .single();

      if (fetchErr || !existingStu) {
        throw new ApiError('Student record not found', 404);
      }

      const payload = (body || {}) as Record<string, unknown>;
      const isAdmin = user.role === 'admin';

      if (!isAdmin) {
        const fac = await resolveFacultyForUser(user);
        if (!fac?.id) {
          throw new ApiError('Faculty profile not found for your account.', 403);
        }
        const stuSection = String(existingStu.class_code || existingStu.section || '').trim().toUpperCase();
        const { data: coordMatch } = await supabase
          .from('class_coordinators')
          .select('id')
          .eq('faculty_id', fac.id)
          .ilike('class_code', stuSection)
          .maybeSingle();

        if (!coordMatch) {
          throw new ApiError('You can only edit personal details for students in sections where you are the Class Coordinator.', 403);
        }

        if (
          (payload.register_number !== undefined && String(payload.register_number).trim() !== String(existingStu.register_number || existingStu.student_id || '').trim()) ||
          (payload.class_code !== undefined && String(payload.class_code).trim().toUpperCase() !== stuSection) ||
          payload.name !== undefined ||
          payload.display_name !== undefined
        ) {
          throw new ApiError('Only administrators can modify register number, student name, or class code.', 403);
        }
      }

      const updateData: Record<string, unknown> = {};
      if (payload.phone !== undefined) updateData.phone = payload.phone ? String(payload.phone).trim() : null;
      if (payload.parent_name !== undefined) updateData.parent_name = payload.parent_name ? String(payload.parent_name).trim() : null;
      if (payload.parent_phone !== undefined) updateData.parent_phone = payload.parent_phone ? String(payload.parent_phone).trim() : null;
      if (payload.address !== undefined) updateData.address = payload.address ? String(payload.address).trim() : null;

      if (isAdmin) {
        if (payload.register_number !== undefined) {
          const nextReg = String(payload.register_number || '').trim();
          if (!nextReg || /\s/.test(nextReg) || !/^[A-Za-z0-9_-]+$/.test(nextReg)) {
            throw new ApiError('Register number must contain only letters, digits, underscores, or hyphens (no spaces).', 400);
          }
          if (nextReg.length < 6) {
            throw new ApiError('Register number must be at least 6 characters.', 400);
          }
          const currentReg = String(existingStu.register_number || existingStu.student_id || '').trim();
          if (nextReg.toLowerCase() !== currentReg.toLowerCase()) {
            const { data: dupStu } = await supabase
              .from('student_profiles')
              .select('id')
              .or(`student_id.eq.${nextReg},register_number.eq.${nextReg}`)
              .neq('id', id)
              .maybeSingle();
            if (dupStu) {
              throw new ApiError(`Another student already uses register number ${nextReg}.`, 409);
            }
          }
          updateData.register_number = nextReg;
          updateData.student_id = nextReg;
        }

        if (payload.class_code !== undefined) {
          const nextClassCode = String(payload.class_code || '').trim().toUpperCase();
          if (!nextClassCode || !/^[0-9]{2}[A-Za-z0-9]+$/.test(nextClassCode)) {
            throw new ApiError('Valid class_code with batch prefix (e.g. 24S01) is required.', 400);
          }
          const batchInfo = resolveStudentBatchInfo(nextClassCode);
          updateData.class_code = nextClassCode;
          updateData.section = nextClassCode;
          updateData.year = batchInfo.year;
        }
      }

      let updatedStudent = existingStu;
      if (Object.keys(updateData).length > 0) {
        const { data: updatedRow, error: stuErr } = await supabase
          .from('student_profiles')
          .update(updateData)
          .eq('id', id)
          .select()
          .single();

        if (stuErr) throw new ApiError(stuErr.message, 400);
        updatedStudent = updatedRow;
      }

      if (isAdmin && (payload.name !== undefined || payload.display_name !== undefined)) {
        const nextName = String(payload.name ?? payload.display_name ?? '').trim();
        if (!nextName) throw new ApiError('Student name cannot be empty.', 400);
        if (existingStu.user_id) {
          const { error: profErr } = await supabase
            .from('profiles')
            .update({ display_name: nextName })
            .eq('id', existingStu.user_id);
          if (profErr) throw new ApiError(profErr.message, 400);
        }
      }

      return updatedStudent as unknown as T;
    }

    // 1. Faculty updates own profile (cabin, phone, office_hours, bio)
    if (route === '/faculty/my-profile') {
      const user = await getCurrentUserProfile();
      if (!user) throw new ApiError('Authentication required', 401);

      const payload = body as Record<string, unknown>;
      const allowed = {
        cabin: payload.cabin || null,
        phone: payload.phone || null,
        office_hours: payload.office_hours || null,
        bio: payload.bio || null,
      };

      let { data, error } = await supabase
        .from('faculty_profiles')
        .update(allowed)
        .eq('user_id', user.id)
        .select()
        .maybeSingle();

      if (!data && user.email) {
        const { data: byEmail, error: emailErr } = await supabase
          .from('faculty_profiles')
          .update(allowed)
          .ilike('email', user.email)
          .select()
          .maybeSingle();
        data = byEmail;
        error = emailErr;
      }
      if (!data && user.role === 'hod') {
        const { data: byHod, error: hodErr } = await supabase
          .from('faculty_profiles')
          .update(allowed)
          .or('faculty_alias.eq.faculty2,designation.ilike.%head of department%')
          .select()
          .maybeSingle();
        data = byHod;
        error = hodErr;
      }

      if (error && !data) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 2. Archive or Update Procedure (HOD & Admin)
    if (route.startsWith('/procedures/')) {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      const id = route.replace('/procedures/', '').replace('/archive', '');
      const isArchive = route.endsWith('/archive');
      let payload: Record<string, unknown>;

      if (isArchive) {
        payload = { is_active: false };
      } else {
        const raw = body as Record<string, unknown>;
        const title = String(raw.title || '').trim();
        const category = String(raw.category || '').trim();
        if (!title || !category) {
          throw new ApiError('Procedure title and category are required', 400);
        }
        payload = {
          title,
          category,
          description: raw.description ? String(raw.description).trim() : null,
          steps: Array.isArray(raw.steps) ? raw.steps : [],
          required_documents: Array.isArray(raw.required_documents) ? raw.required_documents : [],
          responsible_faculty_id: raw.responsible_faculty_id || null,
          updated_at: new Date().toISOString(),
        };
      }

      const { data, error } = await supabase
        .from('procedures')
        .update(payload)
        .eq('id', id)
        .select()
        .single();

      if (error) throw new ApiError(error.message, 400);
      return data as unknown as T;
    }

    // 3. Archive or Update Document (HOD & Admin)
    if (route.startsWith('/documents/')) {
      const user = await getCurrentUserProfile();
      if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
        throw new ApiError('Access restricted to department leadership', 403);
      }

      if (route.endsWith('/archive')) {
        const id = route.split('/')[2];
        const { error } = await supabase.from('documents').update({ is_active: false }).eq('id', id);
        if (error) throw new ApiError(error.message, 400);
        return { id, is_active: false } as unknown as T;
      }

      const id = route.replace('/documents/', '');
      const { data: existingDoc, error: existingErr } = await supabase
        .from('documents')
        .select('id, storage_path')
        .eq('id', id)
        .maybeSingle();
      if (existingErr || !existingDoc) {
        throw new ApiError(existingErr?.message || 'Document not found', 404);
      }

      let title = '';
      let category = '';
      let description: string | null = null;
      let replacementFile: File | null = null;

      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        title = String(body.get('title') || '').trim();
        category = String(body.get('category') || '').trim();
        description = String(body.get('description') || '').trim() || null;
        const maybeFile = body.get('file');
        if (maybeFile instanceof File && maybeFile.size > 0) {
          replacementFile = maybeFile;
        }
      } else {
        const raw = (body || {}) as Record<string, unknown>;
        title = String(raw.title || '').trim();
        category = String(raw.category || '').trim();
        description = raw.description ? String(raw.description).trim() : null;
      }

      if (!title || !category) {
        throw new ApiError('Document title and category are required', 400);
      }

      const updateFields: Record<string, unknown> = {
        title,
        category,
        description,
      };

      let newStoragePath: string | null = null;
      if (replacementFile) {
        newStoragePath = `${Date.now()}_${replacementFile.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
        const { error: uploadErr } = await supabase.storage
          .from('documents')
          .upload(newStoragePath, replacementFile, {
            contentType: replacementFile.type || 'application/pdf',
            upsert: false,
          });
        if (uploadErr) {
          throw new ApiError(`Storage upload failed: ${formatStorageError(uploadErr, 'Upload rejected')}`, 400);
        }
        updateFields.storage_path = newStoragePath;
        updateFields.original_filename = replacementFile.name;
        updateFields.mime_type = replacementFile.type || 'application/pdf';
        updateFields.file_size_bytes = replacementFile.size;
      }

      const { data: updatedDoc, error: upErr } = await supabase
        .from('documents')
        .update(updateFields)
        .eq('id', id)
        .select()
        .single();

      if (upErr) {
        if (newStoragePath) {
          await supabase.storage.from('documents').remove([newStoragePath]);
        }
        throw new ApiError(upErr.message, 400);
      }

      if (newStoragePath && existingDoc.storage_path) {
        const oldPath = normalizeDocumentPath(String(existingDoc.storage_path));
        if (oldPath && oldPath !== newStoragePath) {
          await supabase.storage.from('documents').remove([oldPath]);
        }
      }

      return updatedDoc as unknown as T;
    }

    // 4. Toggle User Active (Admin only, syncs linked faculty_profiles.is_active)
    if (route.startsWith('/users/') && route.endsWith('/active')) {
      const user = await getCurrentUserProfile();
      if (!user || user.role !== 'admin') throw new ApiError('Admin authorization required', 403);

      const id = route.split('/')[2];
      if (!id) throw new ApiError('User ID is required', 400);
      const params = new URLSearchParams(path.split('?')[1] || '');
      const active = params.get('active') === 'true';

      if (!active && id === user.id) {
        throw new ApiError('You cannot deactivate your own admin account.', 400);
      }

      const updatedRows = await setProfilesActiveStatus([id], active, true);
      if (updatedRows.length === 0) {
        throw new ApiError('Account not found or update not permitted.', 403);
      }

      return { id, is_active: active } as unknown as T;
    }

    throw new ApiError(`Endpoint PATCH ${path} not implemented`, 404);
  },

  async delete<T>(path: string): Promise<T> {
    const route = path.split('?')[0];
    const user = await getCurrentUserProfile();
    if (!user || (user.role !== 'hod' && user.role !== 'admin')) {
      throw new ApiError('Access restricted to department leadership', 403);
    }

    // 1. Delete Procedure (HOD & Admin)
    if (route.startsWith('/procedures/')) {
      const id = route.replace('/procedures/', '');
      if (!id) throw new ApiError('Procedure ID is required', 400);

      const { error } = await supabase.from('procedures').delete().eq('id', id);
      if (error) throw new ApiError(error.message, 400);
      return { id, deleted: true } as unknown as T;
    }

    // 2. Delete Document + Storage file (HOD & Admin)
    if (route.startsWith('/documents/')) {
      const id = route.replace('/documents/', '');
      if (!id) throw new ApiError('Document ID is required', 400);

      const { data: existingDoc } = await supabase
        .from('documents')
        .select('id, storage_path')
        .eq('id', id)
        .maybeSingle();

      const { error } = await supabase.from('documents').delete().eq('id', id);
      if (error) throw new ApiError(error.message, 400);

      if (existingDoc?.storage_path) {
        const cleanPath = normalizeDocumentPath(String(existingDoc.storage_path));
        if (cleanPath) {
          await supabase.storage.from('documents').remove([cleanPath]);
        }
      }

      return { id, deleted: true } as unknown as T;
    }

    // 3. Delete User Account (Admin only)
    if (route.startsWith('/users/')) {
      if (user.role !== 'admin') throw new ApiError('Admin authorization required', 403);
      const id = route.replace('/users/', '');
      if (!id) throw new ApiError('User ID is required', 400);
      if (id === user.id) {
        throw new ApiError('You cannot delete your own admin account.', 400);
      }

      const res = await deleteUserAccounts([id]);
      return { id, deleted: true, ...res } as unknown as T;
    }

    throw new ApiError(`Endpoint DELETE ${path} not implemented`, 404);
  },
};
