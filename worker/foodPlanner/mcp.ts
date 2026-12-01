import { z } from 'zod';
import { handleFoodPlanner, readPlannerStatus, runCurrentCycle, type FoodPlannerEnv } from './service';
import { json, readBody } from '../project73/http';

const tools = [
  { name: 'planner_status', description: 'Read the authenticated user’s current three-day food planning cycle, live grocery costs, inventory questions and proposed delivery. Never includes Picnic credentials.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'planner_run_current_cycle', description: 'Prepare or resume only the current Amsterdam calendar cycle. Research recipes, persist menu, check relevant stock, price food+drinks separately from household goods, and synchronise app-owned Picnic cart quantities if enabled. Protect manual cart items. Never approve a delivery slot, checkout, order or pay. Stock questions and budget issues remain visible in the app. activate=true initialises the explicitly requested 88kg to75kg sedentary profile once.', inputSchema: { type: 'object', properties: { activate: { type: 'boolean', default: false } }, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
];
export async function handlePlannerMcp(request: Request, env: FoodPlannerEnv): Promise<Response> {
  const parsed = await readBody(request, z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number(), z.null()]).optional(), method: z.string(), params: z.record(z.string(), z.unknown()).optional() }));
  if (!parsed.ok) return parsed.response;
  const { id = null, method, params = {} } = parsed.value;
  const result = (value: unknown) => json({ jsonrpc: '2.0', id, result: value });
  if (method === 'server/discover') return result({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} } });
  if (method === 'initialize') return result({ protocolVersion: '2026-07-28', capabilities: { tools: {} }, serverInfo: { name: 'Project75 Food Planner', version: '1.0.0' } });
  if (method.startsWith('notifications/')) return new Response(null, { status: 204 });
  if (method === 'tools/list') return result({ tools });
  if (method !== 'tools/call') return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId) return json({ jsonrpc: '2.0', id, error: { code: -32001, message: 'Authenticated Site identity required' } }, 401);
  try {
    let value: unknown;
    if (params.name === 'planner_status') value = await readPlannerStatus(env, userId);
    else if (params.name === 'planner_run_current_cycle') {
      const args = z.object({ activate: z.boolean().default(false) }).strict().parse(params.arguments ?? {});
      if (args.activate) {
        const response = await handleFoodPlanner(new Request(new URL('/api/food-planner/activate', request.url), { method: 'POST' }), env, userId);
        if (!response) throw new Error('Planner activation unavailable');
        value = await response.json();
        if (!response.ok) return result({ content: [{ type: 'text', text: JSON.stringify(value) }], isError: true });
      } else value = await runCurrentCycle(env, userId);
    } else throw new Error('Unknown planner tool');
    return result({ content: [{ type: 'text', text: JSON.stringify(value) }], isError: false });
  } catch { return result({ content: [{ type: 'text', text: 'Planner unavailable. Read planner_status to inspect the saved cycle and retry. No order or payment was made.' }], isError: true }); }
}
