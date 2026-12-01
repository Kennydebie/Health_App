import { z } from 'zod';
import { currentCycle, plannerState } from '../../src/lib/foodPlanner/cycle';
import { amsterdamDate } from '../../src/lib/foodPlanner/schedule';
import { readUserData } from '../dataStore';
import { json, readBody } from './http';
import { runDailyPlannerImages } from './plannerImageRefresh';
import { plannerData, readResearchStatus, runPlanner, type PlannerEnv } from './plannerRun';
import type { Project73Deps } from './routes';

/**
 * Minimal MCP endpoint (JSON-RPC over POST /mcp) so a scheduled OpenAI Sites task can run the
 * planner while the app is closed. It uses the same run as the cron and the app (claimed once per
 * cycle, so it can never plan twice) and only for the authenticated Site user. The tools cannot
 * approve a delivery, order or pay.
 */

const PROTOCOL_VERSION = '2026-07-28';

const tools = [
  {
    name: 'planner_status',
    description: 'Read the signed-in user’s current three-day food cycle: status, budget (food+drinks vs household), proposed delivery and open stock questions. Never includes Picnic credentials.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'planner_run_current_cycle',
    description: 'Plan the current Amsterdam calendar cycle if it is due and not planned yet (never a missed earlier cycle): menu, stock check, prices and app-owned Picnic cart quantities. Manual cart items are protected. Never approves a delivery slot, never orders or pays.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'planner_refresh_images',
    description: 'For the authorized Site owner, fill missing exact recipe and Picnic product illustrations from stored planner data. Makes at most two attempts per call and six per Amsterdam day, including failures. Returns image keys and counts so the cloud task can verify persistence. Does not read or change the Picnic cart.',
    inputSchema: { type: 'object', properties: { maxAttempts: { type: 'integer', minimum: 1, maximum: 2 } }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
];

const imageRefreshArguments = z.object({ maxAttempts: z.number().int().min(1).max(2).optional() }).strict();

const rpcSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().max(100),
  params: z.record(z.string(), z.unknown()).optional(),
});

async function status(env: PlannerEnv, userId: string) {
  const snapshot = env.DB ? await readUserData(env.DB, userId) : null;
  const data = plannerData(snapshot?.data ?? null);
  if (!data) return { planned: false, message: 'Nog geen gesynchroniseerde gegevens voor de planner.' };
  const state = plannerState(data);
  const cycle = currentCycle(state, amsterdamDate());
  const research = await readResearchStatus(env, userId);
  const summary = research.rounds[0];
  const researchStatus = { nextRunDate: research.nextRunDate, lastRound: summary && { startedAt: summary.startedAt, status: summary.status, phase: summary.phase, recipesAccepted: summary.recipesAccepted, selectedRecipeIds: summary.selectedRecipeIds, actualCostMicrousd: summary.actualCostMicrousd, limitReason: summary.limitReason } };
  if (!cycle) return { planned: false, nextCycleDate: state.settings.firstCycleDate, research: researchStatus };
  return {
    planned: true,
    research: researchStatus,
    cycleStart: cycle.startDate,
    status: cycle.status,
    cartNote: cycle.cartNote ?? null,
    budget: cycle.budget ?? null,
    delivery: cycle.delivery ? { windowStart: cycle.delivery.windowStart, windowEnd: cycle.delivery.windowEnd, approved: cycle.delivery.approved } : null,
    openQuestions: state.questions.filter((question) => !question.answer).map((question) => question.text),
  };
}

export async function handlePlannerMcp(request: Request, env: PlannerEnv, userId: string | null, deps: Project73Deps = {}): Promise<Response> {
  const parsed = await readBody(request, rpcSchema);
  if (!parsed.ok) return parsed.response;
  const { id = null, method, params = {} } = parsed.value;
  const result = (value: unknown) => json({ jsonrpc: '2.0', id, result: value });
  if (method === 'server/discover') return result({ supportedVersions: [PROTOCOL_VERSION], capabilities: { tools: {} } });
  if (method === 'initialize') return result({ protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: 'Food Planner', version: '1.0.0' } });
  if (method.startsWith('notifications/')) return new Response(null, { status: 204 });
  if (method === 'tools/list') return result({ tools });
  if (method !== 'tools/call') return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
  if (!userId) return json({ jsonrpc: '2.0', id, error: { code: -32001, message: 'Authenticated Site identity required' } }, 401);
  const text = (value: unknown, isError = false) => result({ content: [{ type: 'text', text: JSON.stringify(value) }], isError });
  try {
    if (params.name === 'planner_status') return text(await status(env, userId));
    if (params.name === 'planner_refresh_images') {
      const requestSite = request.headers.get('sec-fetch-site');
      const origin = request.headers.get('origin');
      if (requestSite === 'cross-site' || requestSite === 'same-site' || (origin && origin !== new URL(request.url).origin)) {
        return json({ jsonrpc: '2.0', id, error: { code: -32003, message: 'Same-origin Site request required' } }, 403);
      }
      const args = imageRefreshArguments.safeParse(params.arguments ?? {});
      if (!args.success) return json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid image refresh arguments' } });
      const refresh = await runDailyPlannerImages(env, userId, args.data);
      return text(refresh, ['disabled', 'unavailable', 'failed'].includes(refresh.outcome));
    }
    if (params.name === 'planner_run_current_cycle') {
      const run = await runPlanner(env, deps, userId, { trigger: 'scheduled' });
      return text({ outcome: run.outcome, message: run.message, cycleStart: run.cycleStart, status: await status(env, userId) });
    }
    return json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });
  } catch {
    return text({ message: 'Planner niet beschikbaar. Lees planner_status en probeer opnieuw. Er is niets besteld of betaald.' }, true);
  }
}
