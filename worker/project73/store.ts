import { PROJECT73_SCHEMA_STATEMENTS } from '../../db/schema';
import type { D1Database } from '../dataStore';
import type { ShoppingPlan } from '../../src/types/shopping';
import type { ResearchRoundSummary } from '../../src/types/research';

let schemaReady: WeakSet<object> = new WeakSet();

export async function ensureProject73Schema(db: D1Database) {
  if (schemaReady.has(db as object)) return;
  for (const statement of PROJECT73_SCHEMA_STATEMENTS) await db.prepare(statement).run();
  schemaReady.add(db as object);
}

export function resetSchemaCache() {
  schemaReady = new WeakSet();
}

export interface IntegrationRow {
  user_id: string;
  provider: 'picnic';
  status: 'pending_2fa' | 'connected' | 'expired';
  encrypted_auth_key: string | null;
  key_iv: string | null;
  device_id: string;
  country_code: string;
  checkout_enabled: number;
  connected_at: string | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function getIntegration(db: D1Database, userId: string) {
  await ensureProject73Schema(db);
  return db.prepare('SELECT * FROM project73_integrations WHERE user_id = ? AND provider = ? LIMIT 1').bind(userId, 'picnic').first<IntegrationRow>();
}

export async function saveIntegration(db: D1Database, row: Omit<IntegrationRow, 'created_at' | 'updated_at'> & { created_at?: string }) {
  await ensureProject73Schema(db);
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO project73_integrations (user_id, provider, status, encrypted_auth_key, key_iv, device_id, country_code, checkout_enabled, connected_at, last_checked_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, provider) DO UPDATE SET status = excluded.status, encrypted_auth_key = excluded.encrypted_auth_key, key_iv = excluded.key_iv,
      device_id = excluded.device_id, country_code = excluded.country_code, checkout_enabled = excluded.checkout_enabled, connected_at = excluded.connected_at,
      last_checked_at = excluded.last_checked_at, updated_at = excluded.updated_at`)
    .bind(row.user_id, row.provider, row.status, row.encrypted_auth_key, row.key_iv, row.device_id, row.country_code, row.checkout_enabled, row.connected_at, row.last_checked_at, row.created_at ?? now, now)
    .run();
}

export async function updateIntegrationFields(db: D1Database, userId: string, fields: Partial<Pick<IntegrationRow, 'status' | 'checkout_enabled' | 'last_checked_at'>>) {
  await ensureProject73Schema(db);
  const entries = Object.entries(fields);
  if (!entries.length) return;
  const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
  await db.prepare(`UPDATE project73_integrations SET ${assignments}, updated_at = ? WHERE user_id = ? AND provider = 'picnic'`).bind(...entries.map(([, value]) => value), new Date().toISOString(), userId).run();
}

export async function deleteIntegration(db: D1Database, userId: string) {
  await ensureProject73Schema(db);
  await db.prepare('DELETE FROM project73_integrations WHERE user_id = ?').bind(userId).run();
}

export async function saveShoppingPlan(db: D1Database, userId: string, plan: ShoppingPlan) {
  await ensureProject73Schema(db);
  await db.prepare(`INSERT INTO project73_shopping_plans (id, user_id, meal_plan_id, source, version, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version, payload = excluded.payload, updated_at = excluded.updated_at WHERE project73_shopping_plans.user_id = excluded.user_id`)
    .bind(plan.id, userId, plan.mealPlanId, plan.source, plan.version, JSON.stringify(plan), plan.createdAt, plan.updatedAt)
    .run();
  // Keep the last 20 plans per user.
  await db.prepare(`DELETE FROM project73_shopping_plans WHERE user_id = ? AND id NOT IN (SELECT id FROM project73_shopping_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 20)`).bind(userId, userId).run();
}

export async function getShoppingPlan(db: D1Database, userId: string, id: string): Promise<ShoppingPlan | null> {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT payload FROM project73_shopping_plans WHERE id = ? AND user_id = ? LIMIT 1').bind(id, userId).first<{ payload: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as ShoppingPlan;
  } catch {
    return null;
  }
}

export async function latestShoppingPlan(db: D1Database, userId: string): Promise<ShoppingPlan | null> {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT payload FROM project73_shopping_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').bind(userId).first<{ payload: string }>();
  return row ? JSON.parse(row.payload) as ShoppingPlan : null;
}

export interface SyncOperationRow {
  id: string;
  user_id: string;
  shopping_plan_id: string;
  idempotency_key: string;
  status: 'in_progress' | 'completed' | 'failed';
  operations: string;
  result: string | null;
  created_at: string;
  completed_at: string | null;
}

/** Claims an idempotency key. Returns null when it was claimed now, or the existing row. */
export async function claimSyncOperation(db: D1Database, row: Pick<SyncOperationRow, 'id' | 'user_id' | 'shopping_plan_id' | 'idempotency_key' | 'operations'>) {
  await ensureProject73Schema(db);
  const now = new Date().toISOString();
  const inserted = await db.prepare(`INSERT OR IGNORE INTO project73_cart_sync_operations (id, user_id, shopping_plan_id, idempotency_key, status, operations, created_at) VALUES (?, ?, ?, ?, 'in_progress', ?, ?)`)
    .bind(row.id, row.user_id, row.shopping_plan_id, row.idempotency_key, row.operations, now).run();
  if ((inserted.meta?.changes ?? 0) === 1) return null;
  return db.prepare('SELECT * FROM project73_cart_sync_operations WHERE user_id = ? AND idempotency_key = ? LIMIT 1').bind(row.user_id, row.idempotency_key).first<SyncOperationRow>();
}

export async function finishSyncOperation(db: D1Database, id: string, status: 'completed' | 'failed', result: unknown) {
  await db.prepare('UPDATE project73_cart_sync_operations SET status = ?, result = ?, completed_at = ? WHERE id = ?').bind(status, JSON.stringify(result), new Date().toISOString(), id).run();
}

export async function hasRunningSync(db: D1Database, userId: string) {
  await ensureProject73Schema(db);
  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  const row = await db.prepare(`SELECT id FROM project73_cart_sync_operations WHERE user_id = ? AND status = 'in_progress' AND created_at > ? LIMIT 1`).bind(userId, cutoff).first<{ id: string }>();
  return Boolean(row);
}

export type OrderStatus = 'started' | 'payment_pending' | 'confirming' | 'confirmed' | 'failed' | 'cancelled' | 'price_changed';

export interface OrderAttemptRow {
  id: string;
  user_id: string;
  shopping_plan_id: string;
  idempotency_key: string;
  status: OrderStatus;
  picnic_order_id: string | null;
  transaction_id: string | null;
  reviewed_total_cents: number;
  picnic_total_cents: number | null;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  confirmed_at: string | null;
}

export async function claimOrderAttempt(db: D1Database, row: Pick<OrderAttemptRow, 'id' | 'user_id' | 'shopping_plan_id' | 'idempotency_key' | 'reviewed_total_cents'>) {
  await ensureProject73Schema(db);
  const now = new Date().toISOString();
  const inserted = await db.prepare(`INSERT OR IGNORE INTO project73_order_attempts (id, user_id, shopping_plan_id, idempotency_key, status, reviewed_total_cents, created_at, updated_at) VALUES (?, ?, ?, ?, 'started', ?, ?, ?)`)
    .bind(row.id, row.user_id, row.shopping_plan_id, row.idempotency_key, row.reviewed_total_cents, now, now).run();
  if ((inserted.meta?.changes ?? 0) === 1) return null;
  return db.prepare('SELECT * FROM project73_order_attempts WHERE user_id = ? AND idempotency_key = ? LIMIT 1').bind(row.user_id, row.idempotency_key).first<OrderAttemptRow>();
}

export async function getOrderAttempt(db: D1Database, userId: string, id: string) {
  await ensureProject73Schema(db);
  return db.prepare('SELECT * FROM project73_order_attempts WHERE id = ? AND user_id = ? LIMIT 1').bind(id, userId).first<OrderAttemptRow>();
}

export async function activeOrderAttempt(db: D1Database, userId: string, exceptId?: string) {
  await ensureProject73Schema(db);
  const cutoff = new Date(Date.now() - 30 * 60_000).toISOString();
  return db.prepare(`SELECT * FROM project73_order_attempts WHERE user_id = ? AND status IN ('started', 'payment_pending', 'confirming') AND updated_at > ? AND id != ? ORDER BY created_at DESC LIMIT 1`)
    .bind(userId, cutoff, exceptId ?? '').first<OrderAttemptRow>();
}

/** Compare-and-set status transition; returns true when this caller performed the transition. */
export async function transitionOrderAttempt(db: D1Database, id: string, from: OrderStatus[], to: OrderStatus, fields: Partial<Pick<OrderAttemptRow, 'picnic_order_id' | 'transaction_id' | 'picnic_total_cents' | 'error_code' | 'confirmed_at'>> = {}) {
  const entries = Object.entries(fields);
  const assignments = entries.map(([key]) => `, ${key} = ?`).join('');
  const placeholders = from.map(() => '?').join(', ');
  const result = await db.prepare(`UPDATE project73_order_attempts SET status = ?, updated_at = ?${assignments} WHERE id = ? AND status IN (${placeholders})`)
    .bind(to, new Date().toISOString(), ...entries.map(([, value]) => value), id, ...from).run();
  return (result.meta?.changes ?? 0) === 1;
}

export async function readCache<T>(db: D1Database, key: string, maxAgeMs: number): Promise<{ value: T; retrievedAt: string } | null> {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT payload, retrieved_at FROM project73_product_cache WHERE cache_key = ? LIMIT 1').bind(key).first<{ payload: string; retrieved_at: string }>();
  if (!row || Date.now() - Date.parse(row.retrieved_at) > maxAgeMs) return null;
  try {
    return { value: JSON.parse(row.payload) as T, retrievedAt: row.retrieved_at };
  } catch {
    return null;
  }
}

export async function writeCache(db: D1Database, key: string, value: unknown) {
  await ensureProject73Schema(db);
  await db.prepare('INSERT INTO project73_product_cache (cache_key, payload, retrieved_at) VALUES (?, ?, ?) ON CONFLICT (cache_key) DO UPDATE SET payload = excluded.payload, retrieved_at = excluded.retrieved_at')
    .bind(key, JSON.stringify(value), new Date().toISOString()).run();
}

/** Removes every Project 73 server record for a user (integration, plans, operations, orders, caches). */
export async function deleteProject73UserData(db: D1Database, userId: string, cachePrefix: string) {
  await ensureProject73Schema(db);
  for (const table of ['project73_integrations', 'project73_shopping_plans', 'project73_cart_sync_operations', 'project73_order_attempts', 'project73_planning_runs', 'project73_account_leases', 'project73_cart_ownership', 'project73_research_rounds']) {
    await db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId).run();
  }
  await db.prepare('DELETE FROM project73_product_cache WHERE cache_key LIKE ?').bind(`${cachePrefix}%`).run();
}

// ── Food planner runs ───────────────────────────────────────────────────────

export interface PlanningRunRow {
  id: string;
  user_id: string;
  cycle_start: string;
  run_key: string;
  trigger: 'scheduled' | 'manual' | 'app_open';
  status: 'running' | 'completed' | 'failed';
  message: string | null;
  started_at: string;
  finished_at: string | null;
}

const STALE_RUN_MS = 10 * 60_000;

/**
 * Claims a planning run. Returns null when this call owns the run, or the existing row when the
 * same run key already ran (completed), is running, or failed recently. A failed or stale run may
 * be claimed again, so a crash never blocks the cycle forever.
 */
export async function claimPlanningRun(db: D1Database, row: Pick<PlanningRunRow, 'id' | 'user_id' | 'cycle_start' | 'run_key' | 'trigger'>): Promise<PlanningRunRow | null> {
  await ensureProject73Schema(db);
  const now = new Date().toISOString();
  const inserted = await db.prepare('INSERT OR IGNORE INTO project73_planning_runs (id, user_id, cycle_start, run_key, trigger, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(row.id, row.user_id, row.cycle_start, row.run_key, row.trigger, 'running', now).run();
  if ((inserted.meta?.changes ?? 0) === 1) return null;
  const existing = await db.prepare('SELECT * FROM project73_planning_runs WHERE user_id = ? AND run_key = ? LIMIT 1').bind(row.user_id, row.run_key).first<PlanningRunRow>();
  if (!existing) return null;
  const stale = existing.status === 'running' && Date.now() - Date.parse(existing.started_at) > STALE_RUN_MS;
  if (existing.status === 'failed' || stale) {
    const retried = await db.prepare('UPDATE project73_planning_runs SET id = ?, status = ?, trigger = ?, started_at = ?, finished_at = NULL, message = NULL WHERE user_id = ? AND run_key = ? AND status = ? AND started_at = ?')
      .bind(row.id, 'running', row.trigger, now, row.user_id, row.run_key, existing.status, existing.started_at).run();
    if ((retried.meta?.changes ?? 0) === 1) return null;
  }
  return existing;
}

export async function finishPlanningRun(db: D1Database, id: string, status: 'completed' | 'failed', message: string) {
  await db.prepare('UPDATE project73_planning_runs SET status = ?, message = ?, finished_at = ? WHERE id = ?').bind(status, message.slice(0, 500), new Date().toISOString(), id).run();
}

export async function countRuns(db: D1Database, userId: string, cycleStart: string) {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT COUNT(*) AS count FROM project73_planning_runs WHERE user_id = ? AND cycle_start = ?').bind(userId, cycleStart).first<{ count: number }>();
  return row?.count ?? 0;
}

/** Users with stored data, for the scheduled run. */
export async function listUserIds(db: D1Database, limit = 100) {
  const rows = await db.prepare('SELECT user_id FROM project75_user_data ORDER BY updated_at DESC LIMIT ?').bind(limit).all<{ user_id: string }>();
  return rows.results.map((row) => row.user_id);
}

// ── Durable account-wide locks and cart ownership ───────────────────────────

export type AccountLeaseScope = 'planner' | 'cart';

/** A token is only returned to the operation that atomically acquired the lease. */
export async function acquireAccountLease(db: D1Database, userId: string, scope: AccountLeaseScope, durationMs = 15 * 60_000): Promise<string | null> {
  await ensureProject73Schema(db);
  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + Math.max(1000, durationMs)).toISOString();
  const result = await db.prepare(`INSERT INTO project73_account_leases (user_id, scope, token, expires_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, scope) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at WHERE project73_account_leases.expires_at <= ?`)
    .bind(userId, scope, token, expiresAt, now).run();
  return result.meta?.changes === 1 ? token : null;
}

export async function renewAccountLease(db: D1Database, userId: string, scope: AccountLeaseScope, token: string, durationMs = 15 * 60_000): Promise<boolean> {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + Math.max(1000, durationMs)).toISOString();
  const result = await db.prepare('UPDATE project73_account_leases SET expires_at = ? WHERE user_id = ? AND scope = ? AND token = ? AND expires_at > ?')
    .bind(expiresAt, userId, scope, token, now).run();
  return result.meta?.changes === 1;
}

/** An old worker can never release a newer worker's lease. */
export async function releaseAccountLease(db: D1Database, userId: string, scope: AccountLeaseScope, token: string) {
  await db.prepare('DELETE FROM project73_account_leases WHERE user_id = ? AND scope = ? AND token = ?').bind(userId, scope, token).run();
}

export interface CartOwnership {
  counts: Record<string, number>;
  observedCounts: Record<string, number>;
  /** Cart identity when the adapter supports it; null means that identity was unavailable. */
  cartId: string | null;
  /** Set before any remote mutation and cleared only after an authoritative readback. */
  uncertain: boolean;
}

export async function readCartOwnership(db: D1Database, userId: string): Promise<CartOwnership | null> {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT payload FROM project73_cart_ownership WHERE user_id = ?').bind(userId).first<{ payload: string }>();
  if (!row) return null;
  try { return JSON.parse(row.payload) as CartOwnership; } catch { return { counts: {}, observedCounts: {}, cartId: null, uncertain: true }; }
}

export async function saveCartOwnership(db: D1Database, userId: string, ownership: CartOwnership) {
  await ensureProject73Schema(db);
  await db.prepare(`INSERT INTO project73_cart_ownership (user_id, payload, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`)
    .bind(userId, JSON.stringify(ownership), new Date().toISOString()).run();
}

// ── Research rounds and reserved provider budget (millionths of USD) ────────

export type ResearchRoundRecord = ResearchRoundSummary;

function microdollars(value: number | null | undefined) {
  if (value == null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid research budget amount.');
  return value;
}

/** Reserved amounts are deliberately conservative until the caller settles the reservation. */
export async function sumBudgetReservations(db: D1Database, userId: string, monthStartISO: string): Promise<number> {
  await ensureProject73Schema(db);
  const row = await db.prepare(`SELECT COALESCE(SUM(MAX(reserved_cost_microusd, COALESCE(actual_cost_microusd, 0))), 0) AS amount
    FROM project73_research_rounds WHERE user_id = ? AND started_at >= ?`)
    .bind(userId, monthStartISO).first<{ amount: number }>();
  return row?.amount ?? 0;
}

/**
 * Atomically reserves the round and its maximum provider spend. Duplicate due slots and a
 * competing reservation cannot bypass the monthly ceiling, even across Worker instances.
 */
export async function beginResearchRound<T extends ResearchRoundRecord>(db: D1Database, userId: string, round: T, monthlyLimitMicrousd = Number.MAX_SAFE_INTEGER, monthStartISO = round.startedAt.slice(0, 7) + '-01T00:00:00.000Z', projectLimitMicrousd = Number.MAX_SAFE_INTEGER): Promise<boolean> {
  await ensureProject73Schema(db);
  const reserved = microdollars(round.reservedCostMicrousd)!;
  const actual = microdollars(round.actualCostMicrousd);
  microdollars(monthlyLimitMicrousd);
  const result = await db.prepare(`INSERT OR IGNORE INTO project73_research_rounds (id, user_id, cycle_start, due_slot, started_at, status, reserved_cost_microusd, actual_cost_microusd, payload, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE ? = 0 OR (
      ? + COALESCE((SELECT SUM(MAX(reserved_cost_microusd, COALESCE(actual_cost_microusd, 0))) FROM project73_research_rounds WHERE user_id = ? AND started_at >= ?), 0) <= ?
      AND ? + COALESCE((SELECT SUM(MAX(reserved_cost_microusd, COALESCE(actual_cost_microusd, 0))) FROM project73_research_rounds WHERE started_at >= ?), 0) <= ?
    )`)
    .bind(round.id, userId, round.cycleStart, round.dueSlot, round.startedAt, round.status, reserved, actual, JSON.stringify(round), round.updatedAt ?? round.startedAt, reserved, reserved, userId, monthStartISO, monthlyLimitMicrousd, reserved, monthStartISO, projectLimitMicrousd).run();
  return result.meta?.changes === 1;
}

/** Save progress; retain the maximum reservation while calls may still be in flight. */
export async function saveResearchRound<T extends ResearchRoundRecord>(db: D1Database, userId: string, round: T) {
  await ensureProject73Schema(db);
  const actual = microdollars(round.actualCostMicrousd);
  const reserved = round.status === 'running' || round.uncertainCost ? Math.max(microdollars(round.reservedCostMicrousd) ?? 0, actual ?? 0) : actual ?? microdollars(round.reservedCostMicrousd);
  const result = await db.prepare(`UPDATE project73_research_rounds SET status = ?, reserved_cost_microusd = ?, actual_cost_microusd = ?, payload = ?, updated_at = ?
    WHERE user_id = ? AND id = ? AND due_slot = ?`)
    .bind(round.status, reserved, actual, JSON.stringify(round), round.updatedAt ?? new Date().toISOString(), userId, round.id, round.dueSlot).run();
  if (result.meta?.changes !== 1) throw new Error('Research round was not reserved.');
}

export async function readResearchRound<T extends ResearchRoundRecord = ResearchRoundRecord>(db: D1Database, userId: string, id: string): Promise<T | null> {
  await ensureProject73Schema(db);
  const row = await db.prepare('SELECT payload FROM project73_research_rounds WHERE user_id = ? AND id = ?').bind(userId, id).first<{ payload: string }>();
  return row ? JSON.parse(row.payload) as T : null;
}

export async function listResearchRounds<T extends ResearchRoundRecord = ResearchRoundRecord>(db: D1Database, userId: string, monthStartISO: string): Promise<T[]> {
  await ensureProject73Schema(db);
  const rows = await db.prepare('SELECT payload FROM project73_research_rounds WHERE user_id = ? AND started_at >= ? ORDER BY started_at DESC LIMIT 200').bind(userId, monthStartISO).all<{ payload: string }>();
  return rows.results.map((row) => JSON.parse(row.payload) as T);
}
