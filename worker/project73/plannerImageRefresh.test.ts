import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import type { PlannerImageWork } from './plannerImageApi';
import { PlannerImageApiError } from './plannerImageApi';
import { deletePlannerImageAttempts, runDailyPlannerImages } from './plannerImageRefresh';
import { readExactRecipeImage } from './recipeImages';
import { createSqliteD1 } from './testing/sqliteD1';

const mocks = vi.hoisted(() => ({ missing: vi.fn(), generate: vi.fn(), product: vi.fn() }));
vi.mock('./plannerImageCandidates', () => ({ listMissingPlannerImages: mocks.missing }));
vi.mock('./plannerImageApi', () => ({ generatePlannerImage: mocks.generate, PlannerImageApiError: class extends Error {
  constructor(public code: string) { super(code); }
} }));
vi.mock('./productImages', () => ({ savePlannerProductImage: mocks.product }));

const USER = 'daily-image-owner';
const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217]);
const now = new Date('2026-12-02T10:00:00Z');
const recipe = (number: number): PlannerImageWork => ({ kind: 'recipe', key: `dish_v1_${number.toString(16).padStart(16, '0')}`,
  name: `Gerecht ${number}`, ingredients: ['200 g skyr'], steps: ['Doe de skyr in een kom.'], method: 'no_cook' });
const product = (number: number): PlannerImageWork => ({ kind: 'product', key: `s-test-${number}`, name: `Product ${number}`, packageSize: '200 g' });

async function fixture(jobs: PlannerImageWork[]) {
  const db = createSqliteD1();
  const products = new Set<string>();
  const media: MediaBucket = { get: vi.fn(async () => null), put: vi.fn(), delete: vi.fn(), list: vi.fn(async () => ({ objects: [], truncated: false })) };
  mocks.missing.mockImplementation(async () => {
    const pending: PlannerImageWork[] = [];
    for (const job of jobs) if (job.kind === 'recipe' ? !await readExactRecipeImage(db, USER, job.key) : !products.has(job.key)) pending.push(job);
    return pending;
  });
  mocks.product.mockImplementation(async (_media, _user, key: string) => {
    if (products.has(key)) return 'already_present';
    products.add(key);
    return 'successful';
  });
  const env = { DB: db, MEDIA: media, OPENAI_API_KEY: 'fake-image-test-key', P75_IMAGE_OWNER_SHA256: await sha256Hex(USER) };
  return { db, env, products };
}

beforeEach(() => {
  vi.restoreAllMocks();
  mocks.missing.mockReset(); mocks.generate.mockReset(); mocks.product.mockReset();
  mocks.generate.mockResolvedValue(jpeg);
});

describe('daily account-scoped planner image refresh', () => {
  it('does no account, schema, media or provider work without the exact configured owner hash', async () => {
    const { db, env } = await fixture([recipe(1)]);
    const prepare = vi.spyOn(db, 'prepare');
    for (const configured of [undefined, '', 'not-a-hash', '0'.repeat(64)]) {
      expect((await runDailyPlannerImages({ ...env, P75_IMAGE_OWNER_SHA256: configured }, USER, { now })).outcome).toBe('disabled');
    }
    expect((await runDailyPlannerImages(env, 'other-user', { now })).outcome).toBe('disabled');
    expect(prepare).not.toHaveBeenCalled();
    expect(mocks.missing).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect((await runDailyPlannerImages({ ...env, OPENAI_API_KEY: undefined }, USER, { now })).outcome).toBe('unavailable');
    expect(prepare).not.toHaveBeenCalled();
  });

  it('processes at most two images in parallel and persists recipe and product outputs without changing user data', async () => {
    const { db, env } = await fixture([recipe(1), product(1), recipe(2)]);
    let active = 0; let highWater = 0;
    mocks.generate.mockImplementation(async () => {
      active += 1; highWater = Math.max(highWater, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return jpeg;
    });
    const result = await runDailyPlannerImages(env, USER, { now });
    expect(result).toMatchObject({ outcome: 'generated', date: '2026-12-02', attempted: 2, generated: { recipe: 1, product: 1 }, attemptsToday: 2, remainingDaily: 4, remaining: 1 });
    expect(highWater).toBe(2);
    expect((await readExactRecipeImage(db, USER, recipe(1).key))?.bytes).toEqual(jpeg);
    expect(mocks.product).toHaveBeenCalledWith(env.MEDIA, USER, product(1).key, jpeg);
    expect(db.raw.prepare("SELECT name FROM sqlite_master WHERE name='project75_user_data'").get()).toBeUndefined();
  });

  it('atomically enforces six daily requests across concurrent invocations, without duplicate jobs', async () => {
    const { db, env } = await fixture(Array.from({ length: 10 }, (_, index) => recipe(index + 1)));
    mocks.generate.mockImplementation(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); return jpeg; });
    const results = await Promise.all(Array.from({ length: 8 }, () => runDailyPlannerImages(env, USER, { now })));
    expect(mocks.generate).toHaveBeenCalledTimes(6);
    expect(results.reduce((sum, item) => sum + item.attempted, 0)).toBe(6);
    const rows = db.raw.prepare('SELECT slot,image_key FROM project75_planner_image_attempts WHERE user_id=? AND day=? ORDER BY slot').all(USER, '2026-12-02') as Array<{ slot: number; image_key: string }>;
    expect(rows.map((row) => row.slot)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(rows.map((row) => row.image_key)).size).toBe(6);
    const limited = await runDailyPlannerImages(env, USER, { now });
    expect(limited).toMatchObject({ outcome: 'daily_limit', attempted: 0, attemptsToday: 6, remainingDaily: 0, limitReached: true, remaining: 4 });
    expect(mocks.generate).toHaveBeenCalledTimes(6);
  });

  it('counts failures and timeouts, never retries the same job that day, and permits retry on a later Amsterdam day', async () => {
    const { db, env } = await fixture([recipe(1), recipe(2)]);
    mocks.generate.mockRejectedValue(new PlannerImageApiError('image_timeout'));
    const first = await runDailyPlannerImages(env, USER, { now });
    expect(first).toMatchObject({ attempted: 2, failed: 2, attemptsToday: 2, errors: ['image_timeout'] });
    const second = await runDailyPlannerImages(env, USER, { now });
    expect(second).toMatchObject({ outcome: 'deferred', attempted: 0, attemptsToday: 2 });
    expect(mocks.generate).toHaveBeenCalledTimes(2);
    mocks.generate.mockResolvedValue(jpeg);
    const nextDay = await runDailyPlannerImages(env, USER, { now: new Date('2026-12-03T10:00:00Z') });
    expect(nextDay).toMatchObject({ attempted: 2, generated: { recipe: 2, product: 0 }, attemptsToday: 2 });
    expect(db.raw.prepare('SELECT COUNT(*) AS count FROM project75_planner_image_attempts').get()).toEqual({ count: 4 });
  });

  it('does not exceed six requests when all jobs fail and reports safe errors only', async () => {
    const { env } = await fixture(Array.from({ length: 10 }, (_, index) => product(index)));
    mocks.generate.mockRejectedValue(new Error('secret-credential and private provider payload'));
    for (let index = 0; index < 3; index++) await runDailyPlannerImages(env, USER, { now });
    const last = await runDailyPlannerImages(env, USER, { now });
    expect(mocks.generate).toHaveBeenCalledTimes(6);
    expect(last).toMatchObject({ outcome: 'daily_limit', attempted: 0, attemptsToday: 6, remainingDaily: 0 });
    expect(JSON.stringify(last)).not.toContain('secret-credential');
    expect(JSON.stringify(last)).not.toContain(env.OPENAI_API_KEY);
  });

  it('honors one-image verification and existing manually populated images supplied by the candidate helper', async () => {
    const { env } = await fixture([recipe(1), recipe(2)]);
    const first = await runDailyPlannerImages(env, USER, { now, maxAttempts: 1 });
    expect(first.attempted).toBe(1);
    expect(first.generatedKeys).toEqual([{ kind: 'recipe', key: recipe(1).key }]);
    mocks.missing.mockResolvedValue([]);
    const present = await runDailyPlannerImages(env, USER, { now });
    expect(present).toMatchObject({ outcome: 'up_to_date', attempted: 0 });
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it('uses Amsterdam calendar days including daylight saving boundaries', async () => {
    const { env } = await fixture([recipe(1)]);
    mocks.generate.mockRejectedValue(new PlannerImageApiError('image_quota'));
    const before = await runDailyPlannerImages(env, USER, { now: new Date('2026-03-28T23:30:00Z'), maxAttempts: 1 });
    const after = await runDailyPlannerImages(env, USER, { now: new Date('2026-03-29T22:30:00Z'), maxAttempts: 1 });
    expect(before.date).toBe('2026-03-29');
    expect(after.date).toBe('2026-03-30');
    expect(before.attempted + after.attempted).toBe(2);
  });

  it('blocks an active job across midnight but permits a later-day claim after its crashed lease expires', async () => {
    const { db, env } = await fixture([recipe(1)]);
    const started = Date.parse('2026-12-01T22:59:50Z');
    await runDailyPlannerImages(env, USER, { now: new Date(started), maxAttempts: 0 });
    db.raw.prepare('INSERT INTO project75_planner_image_attempts (user_id,day,slot,kind,image_key,claim_token,started_at,lease_until,status) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(USER, '2026-12-01', 1, 'recipe', recipe(1).key, 'crashed-claim', started, started + 120_000, 'running');
    const active = await runDailyPlannerImages(env, USER, { now: new Date('2026-12-01T23:00:10Z') });
    expect(active).toMatchObject({ date: '2026-12-02', attempted: 0, inProgress: 1 });
    const expired = await runDailyPlannerImages(env, USER, { now: new Date('2026-12-01T23:02:01Z') });
    expect(expired).toMatchObject({ date: '2026-12-02', attempted: 1, generated: { recipe: 1, product: 0 } });
  });

  it('does not save or complete a stale claim after a newer success', async () => {
    const { db, env } = await fixture([recipe(1)]);
    let wall = now.getTime();
    vi.spyOn(Date, 'now').mockImplementation(() => wall);
    mocks.generate.mockImplementation(async () => {
      wall += 180_000;
      db.raw.prepare('INSERT INTO project75_planner_image_attempts (user_id,day,slot,kind,image_key,claim_token,started_at,lease_until,status) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(USER, '2026-12-03', 1, 'recipe', recipe(1).key, 'newer-claim', wall, wall, 'succeeded');
      return jpeg;
    });
    const result = await runDailyPlannerImages(env, USER, { now, maxAttempts: 1 });
    expect(result.generated.recipe).toBe(0);
    expect(result.errors).toContain('image_stale_claim');
    expect(await readExactRecipeImage(db, USER, recipe(1).key)).toBeNull();
    expect(db.raw.prepare('SELECT status FROM project75_planner_image_attempts WHERE claim_token=?').get('newer-claim')).toEqual({ status: 'succeeded' });
  });

  it('does not begin a paid request after account deletion removes the reserved claim', async () => {
    const { db, env } = await fixture([recipe(1)]);
    const original = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((query) => {
      const statement = original(query);
      if (query.includes('SELECT 1 AS active')) {
        const first = statement.first.bind(statement);
        statement.first = async <T>() => {
          await deletePlannerImageAttempts(db, USER);
          return first<T>();
        };
      }
      return statement;
    });
    const result = await runDailyPlannerImages(env, USER, { now, maxAttempts: 1 });
    expect(result.attempted).toBe(0);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(await readExactRecipeImage(db, USER, recipe(1).key)).toBeNull();
  });

  it('does not charge a new-day provider request to a reservation made just before midnight', async () => {
    const { db, env } = await fixture([recipe(1)]);
    let wall = Date.parse('2026-12-01T22:59:59Z');
    const started = new Date(wall);
    vi.spyOn(Date, 'now').mockImplementation(() => wall);
    const original = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((query) => {
      const statement = original(query);
      if (query.includes('SELECT 1 AS active')) {
        const first = statement.first.bind(statement);
        statement.first = async <T>() => { wall += 2000; return first<T>(); };
      }
      return statement;
    });
    const result = await runDailyPlannerImages(env, USER, { now: started, maxAttempts: 1 });
    expect(result.attempted).toBe(0);
    expect(result.errors).toContain('image_day_changed');
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('deletes only the requested account ledger', async () => {
    const { db, env } = await fixture([recipe(1)]);
    await runDailyPlannerImages(env, USER, { now });
    db.raw.prepare('INSERT INTO project75_planner_image_attempts (user_id,day,slot,kind,image_key,claim_token,started_at,lease_until,status) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('other-user', '2026-12-02', 1, 'product', 'other-product', 'other-claim', now.getTime(), now.getTime(), 'failed');
    await deletePlannerImageAttempts(db, USER);
    expect(db.raw.prepare('SELECT user_id FROM project75_planner_image_attempts').all()).toEqual([{ user_id: 'other-user' }]);
    expect((await readExactRecipeImage(db, USER, recipe(1).key))?.bytes).toEqual(jpeg);
  });
});
