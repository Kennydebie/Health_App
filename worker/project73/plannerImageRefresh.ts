import attemptSchema from '../../drizzle/0008_planner_image_attempts.sql?raw';
import { amsterdamDate } from '../../src/lib/foodPlanner/schedule';
import { isRecipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { D1Database } from '../dataStore';
import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import { generatePlannerImage, PlannerImageApiError, type PlannerImageWork } from './plannerImageApi';
import { listMissingPlannerImages } from './plannerImageCandidates';
import { savePlannerProductImage } from './productImages';
import { saveExactRecipeImage } from './recipeImages';

const DAILY_LIMIT = 6;
// Longer than the API helper's 30-second hard deadline; crashed claims block only briefly.
const LEASE_MS = 120_000;
const ready = new WeakSet<D1Database>();
const API_ERRORS = new Set(['image_auth', 'image_quota', 'image_model', 'image_rate_limit', 'image_timeout', 'image_provider', 'image_invalid', 'image_input']);
const PRODUCT_KEY = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;

export interface PlannerImageRefreshEnv {
  DB?: D1Database;
  MEDIA?: MediaBucket;
  OPENAI_API_KEY?: string;
  P75_IMAGE_OWNER_SHA256?: string;
}
export interface PlannerImageRefreshResult {
  outcome: 'generated' | 'up_to_date' | 'daily_limit' | 'deferred' | 'disabled' | 'unavailable' | 'failed';
  date: string;
  attempted: number;
  generated: { recipe: number; product: number };
  generatedKeys: Array<{ kind: PlannerImageWork['kind']; key: string }>;
  alreadyPresent: number;
  failed: number;
  attemptsToday: number;
  remainingDaily: number;
  remaining: number | null;
  remainingIsLowerBound: boolean;
  limitReached: boolean;
  inProgress: number;
  errors: string[];
}
interface Claim { work: PlannerImageWork; token: string; startedAt: number }

async function ensureAttempts(db: D1Database) {
  if (ready.has(db)) return;
  const statements = attemptSchema.split(';').map((part) => part.trim()).filter(Boolean).map((part) => db.prepare(part));
  if (db.batch) await db.batch(statements); else for (const statement of statements) await statement.run();
  ready.add(db);
}

/** Wipe only the authenticated account's ledger; images have their own account-scoped deletion. */
export async function deletePlannerImageAttempts(db: D1Database, userId: string) {
  await ensureAttempts(db);
  await db.prepare('DELETE FROM project75_planner_image_attempts WHERE user_id = ?').bind(userId).run();
}

function safeWork(work: PlannerImageWork) {
  return Boolean(work && typeof work.key === 'string' && typeof work.name === 'string' && work.name.trim()
    && (work.kind === 'recipe' ? isRecipePhotoKey(work.key) : work.kind === 'product' && PRODUCT_KEY.test(work.key)));
}

/** One SQLite statement reserves both a counted daily slot and the unique job/day identity. */
async function claim(db: D1Database, userId: string, day: string, work: PlannerImageWork, now: number): Promise<Claim | null> {
  const token = crypto.randomUUID();
  const result = await db.prepare(`INSERT OR IGNORE INTO project75_planner_image_attempts
    (user_id,day,slot,kind,image_key,claim_token,started_at,lease_until,status)
    SELECT ?,?,slots.value,?,?,?,?,?,'running'
    FROM json_each('[1,2,3,4,5,6]') AS slots
    WHERE NOT EXISTS (SELECT 1 FROM project75_planner_image_attempts used WHERE used.user_id=? AND used.day=? AND used.slot=slots.value)
      AND NOT EXISTS (SELECT 1 FROM project75_planner_image_attempts same WHERE same.user_id=? AND same.kind=? AND same.image_key=? AND same.day=?)
      AND NOT EXISTS (SELECT 1 FROM project75_planner_image_attempts active WHERE active.user_id=? AND active.kind=? AND active.image_key=? AND active.status IN ('running','saving') AND active.lease_until>?)
    ORDER BY slots.value LIMIT 1`)
    .bind(userId, day, work.kind, work.key, token, now, now + LEASE_MS, userId, day, userId, work.kind, work.key, day, userId, work.kind, work.key, now).run();
  return result.meta?.changes === 1 ? { work, token, startedAt: now } : null;
}

/** Recheck immediately before a paid request, including claims removed by account deletion. */
async function activeClaim(db: D1Database, userId: string, claim: Claim, now: number) {
  return Boolean(await db.prepare(`SELECT 1 AS active FROM project75_planner_image_attempts
    WHERE user_id=? AND claim_token=? AND status='running' AND lease_until>?`)
    .bind(userId, claim.token, now).first<{ active: number }>());
}

/** A late result cannot adopt a newer claim or change a terminal ledger row. */
async function beginSave(db: D1Database, userId: string, claim: Claim, now: number) {
  const result = await db.prepare(`UPDATE project75_planner_image_attempts SET status='saving'
    WHERE user_id=? AND claim_token=? AND status='running' AND lease_until>?
      AND NOT EXISTS (SELECT 1 FROM project75_planner_image_attempts newer WHERE newer.user_id=? AND newer.kind=? AND newer.image_key=? AND newer.status='succeeded' AND newer.started_at>?)`)
    .bind(userId, claim.token, now, userId, claim.work.kind, claim.work.key, claim.startedAt).run();
  return result.meta?.changes === 1;
}

async function finish(db: D1Database, userId: string, claim: Claim, status: 'succeeded' | 'failed', now: number, error: string | null) {
  const result = await db.prepare(`UPDATE project75_planner_image_attempts SET status=?,finished_at=?,lease_until=?,error_code=?
    WHERE user_id=? AND claim_token=? AND status IN ('running','saving') AND lease_until>?
      AND NOT EXISTS (SELECT 1 FROM project75_planner_image_attempts newer WHERE newer.user_id=? AND newer.kind=? AND newer.image_key=? AND newer.status='succeeded' AND newer.started_at>?)`)
    .bind(status, now, now, error, userId, claim.token, now, userId, claim.work.kind, claim.work.key, claim.startedAt).run();
  return result.meta?.changes === 1;
}

async function dailyCounts(db: D1Database, userId: string, day: string, now: number) {
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM project75_planner_image_attempts WHERE user_id=? AND day=?`).bind(userId, day).first<{ count: number }>();
  const active = await db.prepare(`SELECT COUNT(*) AS count FROM project75_planner_image_attempts WHERE user_id=? AND status IN ('running','saving') AND lease_until>?`).bind(userId, now).first<{ count: number }>();
  return { attempts: count?.count ?? 0, active: active?.count ?? 0 };
}

/** No automatic retries. A claimed slot counts even when the provider fails, times out or crashes. */
export async function runDailyPlannerImages(env: PlannerImageRefreshEnv, userId: string, options: { now?: Date; fetcher?: typeof fetch; maxAttempts?: number } = {}): Promise<PlannerImageRefreshResult> {
  const wallStarted = Date.now();
  const start = options.now && Number.isFinite(options.now.getTime()) ? options.now.getTime() : wallStarted;
  const nowMs = () => start + Math.max(0, Date.now() - wallStarted);
  const date = amsterdamDate(new Date(start));
  const result: PlannerImageRefreshResult = { outcome: 'disabled', date, attempted: 0, generated: { recipe: 0, product: 0 }, generatedKeys: [],
    alreadyPresent: 0, failed: 0, attemptsToday: 0, remainingDaily: DAILY_LIMIT, remaining: null, remainingIsLowerBound: false, limitReached: false, inProgress: 0, errors: [] };
  // No schema, account reads, media or provider requests until the explicit owner gate passes.
  const owner = env.P75_IMAGE_OWNER_SHA256;
  if (!owner || !/^[a-fA-F0-9]{64}$/.test(owner) || !userId || await sha256Hex(userId) !== owner.toLowerCase()) return result;
  if (!env.DB || !env.OPENAI_API_KEY) return { ...result, outcome: 'unavailable' };
  const db = env.DB;
  const maxAttempts = options.maxAttempts === undefined ? 2 : Number.isFinite(options.maxAttempts) ? Math.min(2, Math.max(0, Math.floor(options.maxAttempts))) : 0;
  try {
    await ensureAttempts(db);
    let counts = await dailyCounts(db, userId, date, nowMs());
    result.attemptsToday = counts.attempts;
    result.remainingDaily = Math.max(0, DAILY_LIMIT - counts.attempts);
    result.limitReached = counts.attempts >= DAILY_LIMIT;
    result.inProgress = counts.active;
    let missing = await listMissingPlannerImages({ DB: db, MEDIA: env.MEDIA }, userId, new Date(nowMs()));
    const seen = new Set<string>();
    const claims: Claim[] = [];
    for (const work of missing) {
      if (claims.length >= maxAttempts || counts.attempts >= DAILY_LIMIT) break;
      if (!safeWork(work) || work.kind === 'product' && !env.MEDIA) continue;
      const identity = `${work.kind}:${work.key}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const acquired = await claim(db, userId, date, work, nowMs());
      if (acquired) { claims.push(acquired); counts.attempts += 1; }
    }
    result.attemptsToday = counts.attempts;
    result.remainingDaily = Math.max(0, DAILY_LIMIT - counts.attempts);
    result.limitReached = counts.attempts >= DAILY_LIMIT;
    const outcomes = await Promise.all(claims.map(async (claimed) => {
      try {
        if (!await activeClaim(db, userId, claimed, nowMs())) return { stale: true };
        // A request that reaches the provider after midnight must use a new day's reservation.
        if (amsterdamDate(new Date(nowMs())) !== date) {
          await finish(db, userId, claimed, 'failed', nowMs(), 'image_day_changed');
          return { error: 'image_day_changed' };
        }
        result.attempted += 1;
        const bytes = await generatePlannerImage(env.OPENAI_API_KEY!, claimed.work, options.fetcher);
        if (!await beginSave(db, userId, claimed, nowMs())) return { stale: true };
        const saved = claimed.work.kind === 'recipe'
          ? await saveExactRecipeImage(db, userId, claimed.work.key, bytes)
          : await savePlannerProductImage(env.MEDIA!, userId, claimed.work.key, bytes);
        if (!await finish(db, userId, claimed, 'succeeded', nowMs(), null)) return { stale: true };
        return { work: claimed.work, saved };
      } catch (error) {
        const code = error instanceof PlannerImageApiError && API_ERRORS.has(error.code) ? error.code : 'image_storage';
        try { await finish(db, userId, claimed, 'failed', nowMs(), code); } catch { /* The already-counted lease remains and expires safely. */ }
        return { error: code };
      }
    }));
    for (const outcome of outcomes) {
      if ('error' in outcome && outcome.error) { result.failed += 1; result.errors.push(outcome.error); }
      else if ('work' in outcome && outcome.work) {
        if (outcome.saved === 'successful') {
          result.generated[outcome.work.kind] += 1;
          result.generatedKeys.push({ kind: outcome.work.kind, key: outcome.work.key });
        } else result.alreadyPresent += 1;
      } else result.errors.push('image_stale_claim');
    }
    counts = await dailyCounts(db, userId, date, nowMs());
    missing = await listMissingPlannerImages({ DB: db, MEDIA: env.MEDIA }, userId, new Date(nowMs()));
    result.attemptsToday = counts.attempts;
    result.remainingDaily = Math.max(0, DAILY_LIMIT - counts.attempts);
    result.limitReached = counts.attempts >= DAILY_LIMIT;
    result.inProgress = counts.active;
    result.remaining = missing.length;
    result.remainingIsLowerBound = missing.length >= 24;
    result.errors = [...new Set(result.errors)];
    result.outcome = result.generatedKeys.length || result.alreadyPresent ? 'generated'
      : !missing.length ? 'up_to_date' : result.limitReached ? 'daily_limit' : result.failed ? 'failed' : 'deferred';
    return result;
  } catch {
    return { ...result, outcome: 'unavailable', errors: ['image_storage'] };
  }
}
