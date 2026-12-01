import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { migrateAppData } from '../../src/lib/appDataMigration';
import { writeUserData } from '../dataStore';
import { resetRateLimits } from './http';
import { resetMockState } from './picnicMock';
import { handlePlannerMcp } from './plannerMcp';
import type { PlannerEnv } from './plannerRun';
import { resetSchemaCache } from './store';
import { createSqliteD1 } from './testing/sqliteD1';

const rpc = (method: string, params?: Record<string, unknown>) => new Request('https://app.example/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T06:00:00Z'));
  resetMockState();
  resetRateLimits();
  resetSchemaCache();
});
afterEach(() => vi.useRealTimers());

describe('planner MCP endpoint for scheduled Sites runs', () => {
  it('lists planner tools and refuses calls without a signed-in user', async () => {
    const env: PlannerEnv = { DB: createSqliteD1(), PICNIC_MODE: 'mock' };
    const list = await (await handlePlannerMcp(rpc('tools/list'), env, null)).json() as { result: { tools: Array<{ name: string }> } };
    expect(list.result.tools.map((tool) => tool.name)).toEqual(['planner_status', 'planner_run_current_cycle', 'planner_refresh_images']);
    expect((await handlePlannerMcp(rpc('tools/call', { name: 'planner_run_current_cycle' }), env, null)).status).toBe(401);
  });

  it('checks image-refresh arguments and keeps an unconfigured account disabled', async () => {
    const env: PlannerEnv = { DB: createSqliteD1(), PICNIC_MODE: 'mock' };
    const params = { name: 'planner_refresh_images', arguments: { maxAttempts: 1 } };
    expect((await handlePlannerMcp(rpc('tools/call', params), env, null)).status).toBe(401);
    const invalid = await handlePlannerMcp(rpc('tools/call', { ...params, arguments: { maxAttempts: 3 } }), env, 'kenny');
    expect(await invalid.json()).toMatchObject({ error: { code: -32602 } });
    const valid = await handlePlannerMcp(rpc('tools/call', params), env, 'kenny');
    const body = await valid.json() as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(body.result.content[0].text)).toMatchObject({ outcome: 'disabled', attempted: 0 });
  });

  it('plans the current cycle once and reports the status', async () => {
    const db = createSqliteD1();
    await writeUserData(db, 'kenny', migrateAppData(createInitialData() as never), 0, 'seed');
    const env: PlannerEnv = { DB: db, PICNIC_MODE: 'mock' };
    const call = async () => {
      const body = await (await handlePlannerMcp(rpc('tools/call', { name: 'planner_run_current_cycle', arguments: {} }), env, 'kenny')).json() as { result: { content: Array<{ text: string }>; isError: boolean } };
      return { ...body.result, value: JSON.parse(body.result.content[0].text) };
    };
    const first = await call();
    expect(first.isError).toBe(false);
    expect(first.value.outcome).toBe('created');
    expect(first.value.status).toMatchObject({ planned: true, cycleStart: '2026-12-01' });
    expect(first.value.status.delivery.approved).toBe(false);
    expect((await call()).value.outcome).toBe('skipped_duplicate');
  });
});
