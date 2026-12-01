import type { PlannerCycle } from '../../src/types/foodPlanner';
import type { D1Database } from '../dataStore';

export interface CartOwnership { counts: Record<string, number>; observedCounts: Record<string, number>; cartId: string | null; uncertain: boolean }

export async function ensurePlannerSchema(db: D1Database) {
  for (const statement of [
    'CREATE TABLE IF NOT EXISTS project73_planner_cycles (user_id TEXT NOT NULL, cycle_start TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, cycle_start))',
    'CREATE TABLE IF NOT EXISTS project73_planner_leases (user_id TEXT NOT NULL, scope TEXT NOT NULL, token TEXT NOT NULL, expires_at TEXT NOT NULL, PRIMARY KEY (user_id, scope))',
    'CREATE TABLE IF NOT EXISTS project73_cart_ownership (user_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS project73_purchase_imports (user_id TEXT NOT NULL, purchase_id TEXT NOT NULL, payload TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY (user_id, purchase_id))',
  ]) await db.prepare(statement).run();
}

export async function acquireLease(db: D1Database, userId: string, scope: 'planner' | 'cart', durationMs = 180_000): Promise<string | null> {
  await ensurePlannerSchema(db);
  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + durationMs).toISOString();
  const result = await db.prepare(`INSERT INTO project73_planner_leases (user_id, scope, token, expires_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, scope) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at WHERE project73_planner_leases.expires_at < ?`).bind(userId, scope, token, expires, now).run();
  return result.meta?.changes === 1 ? token : null;
}

export async function releaseLease(db: D1Database, userId: string, scope: string, token: string) {
  await db.prepare('DELETE FROM project73_planner_leases WHERE user_id = ? AND scope = ? AND token = ?').bind(userId, scope, token).run();
}

export async function saveCycle(db: D1Database, userId: string, cycle: PlannerCycle) {
  await db.prepare(`INSERT INTO project73_planner_cycles (user_id, cycle_start, payload, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, cycle_start) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`).bind(userId, cycle.cycleStart, JSON.stringify(cycle), cycle.updatedAt).run();
}

export async function readCycle(db: D1Database, userId: string, cycleStart: string): Promise<PlannerCycle | null> {
  const row = await db.prepare('SELECT payload FROM project73_planner_cycles WHERE user_id = ? AND cycle_start = ?').bind(userId, cycleStart).first<{ payload: string }>();
  return row ? JSON.parse(row.payload) as PlannerCycle : null;
}

export async function readCartOwnership(db: D1Database, userId: string): Promise<CartOwnership | null> {
  await ensurePlannerSchema(db);
  const row = await db.prepare('SELECT payload FROM project73_cart_ownership WHERE user_id = ?').bind(userId).first<{ payload: string }>();
  return row ? JSON.parse(row.payload) as CartOwnership : null;
}

export async function saveCartOwnership(db: D1Database, userId: string, ownership: CartOwnership) {
  await db.prepare(`INSERT INTO project73_cart_ownership (user_id, payload, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`).bind(userId, JSON.stringify(ownership), new Date().toISOString()).run();
}

export async function importedPurchaseIds(db: D1Database, userId: string): Promise<Set<string>> {
  const rows = await db.prepare('SELECT purchase_id FROM project73_purchase_imports WHERE user_id = ?').bind(userId).all<{ purchase_id: string }>();
  return new Set(rows.results.map((row) => row.purchase_id));
}

export async function recordPurchaseImport(db: D1Database, userId: string, purchaseId: string, payload: unknown) {
  await db.prepare('INSERT OR IGNORE INTO project73_purchase_imports (user_id, purchase_id, payload, imported_at) VALUES (?, ?, ?, ?)').bind(userId, purchaseId, JSON.stringify(payload), new Date().toISOString()).run();
}
