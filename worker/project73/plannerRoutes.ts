import { z } from 'zod';
import { isSameSite, json, rateLimited, readBody } from './http';
import { approveDelivery, readCulinaryRecipes, readResearchStatus, runPlanner, savePlannerResearchSettings, updateCycleCart, type PlannerEnv, type RunResult } from './plannerRun';
import { researchSettingsSchema } from '../../src/lib/foodPlanner/researchSettings';
import type { Project73Deps } from './routes';
import { readExactRecipeImage } from './recipeImages';
import { handleProductImages } from './productImages';
import { handleRecipeImageBackfill } from './recipeImageBackfill';

const runSchema = z.object({ trigger: z.enum(['manual', 'app_open']) });
const cycleSchema = z.object({ cycleId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const approveSchema = cycleSchema.extend({ slotId: z.string().min(1).max(200) });

function view(result: RunResult & { code?: string }) {
  const body = { outcome: result.outcome, message: result.message, cycleStart: result.cycleStart, code: result.code ?? null, snapshot: result.snapshot ?? null };
  return json(body, result.outcome === 'failed' ? (result.code === 'slot_unavailable' ? 409 : 502) : 200);
}

/**
 * /api/planner/* — server-side planning so the schedule, cart and delivery stay consistent:
 * - POST /api/planner/run            plan the current cycle now (manual) or on app open (fallback for the cron)
 * - POST /api/planner/cart           rebuild the list and update the cart after a change (never orders)
 * - POST /api/planner/delivery       select the delivery slot the user approved
 * Each response returns the stored snapshot so the app adopts it instead of overwriting it.
 */
export async function handlePlanner(request: Request, env: PlannerEnv, userId: string | null, deps: Project73Deps = {}): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/planner')) return null;
  if (!userId) return json({ code: 'auth_required' }, 401);
  const recipeImport = await handleRecipeImageBackfill(request, env, userId);
  if (recipeImport) return recipeImport;
  const productImage = await handleProductImages(request, env, userId);
  if (productImage) return productImage;
  if (path === '/api/planner/research/status' && request.method === 'GET') {
    try { return json(await readResearchStatus(env, userId)); }
    catch { return json({ code: 'persistence_unavailable', message: 'Onderzoeksstatus is niet beschikbaar.' }, 503); }
  }
  if (path === '/api/planner/culinary/recipes' && request.method === 'GET') {
    const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) return json({ code: 'invalid_offset' }, 400);
    try { return json(await readCulinaryRecipes(env, userId, offset)); }
    catch { return json({ code: 'persistence_unavailable', message: 'De culinaire kennisbank is niet beschikbaar.' }, 503); }
  }
  const image = /^\/api\/planner\/culinary\/images\/([a-zA-Z0-9_-]{1,120})$/.exec(path);
  if (image && request.method === 'GET') {
    const directNavigation = request.headers.get('sec-fetch-site') === 'none' && !request.headers.has('origin');
    if (!directNavigation && !isSameSite(request)) return json({ code: 'forbidden' }, 403);
    if (!env.DB) return json({ code: 'persistence_unavailable' }, 503);
    try {
      const cached = await readExactRecipeImage(env.DB, userId, image[1]);
      if (!cached) return json({ code: 'not_found' }, 404);
      return new Response(new Uint8Array(cached.bytes).buffer, {
        headers: {
          'Content-Type': cached.contentType,
          'Content-Length': String(cached.bytes.length),
          'Cache-Control': cached.cacheControl,
          'Vary': 'Cookie, Authorization',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer',
        },
      });
    } catch { return json({ code: 'persistence_unavailable' }, 503); }
  }
  if (request.method !== 'POST') return json({ code: 'not_found' }, 404);
  if (!isSameSite(request)) return json({ code: 'forbidden' }, 403);
  if (rateLimited(`${userId}:planner`, 30, 60 * 60_000)) return json({ code: 'rate_limited', message: 'Even wachten.' }, 429);
  try {
    if (path === '/api/planner/research/run') {
      const body = await readBody(request, z.object({ force: z.boolean().optional() }).strict());
      if (!body.ok) return body.response;
      return view(await runPlanner(env, deps, userId, { trigger: 'manual', forceResearch: body.value.force ?? true }));
    }
    if (path === '/api/planner/research/settings') {
      const body = await readBody(request, z.object({ settings: researchSettingsSchema }).strict());
      if (!body.ok) return body.response;
      return view(await savePlannerResearchSettings(env, userId, body.value.settings));
    }
    if (path === '/api/planner/run') {
      const body = await readBody(request, runSchema);
      if (!body.ok) return body.response;
      return view(await runPlanner(env, deps, userId, { trigger: body.value.trigger }));
    }
    if (path === '/api/planner/cart') {
      const body = await readBody(request, cycleSchema);
      if (!body.ok) return body.response;
      return view(await updateCycleCart(env, deps, userId, body.value.cycleId));
    }
    if (path === '/api/planner/delivery') {
      const body = await readBody(request, approveSchema);
      if (!body.ok) return body.response;
      return view(await approveDelivery(env, deps, userId, body.value.cycleId, body.value.slotId));
    }
    return json({ code: 'not_found' }, 404);
  } catch {
    return json({ code: 'internal_error', message: 'Er ging iets mis. Probeer het opnieuw.' }, 500);
  }
}
