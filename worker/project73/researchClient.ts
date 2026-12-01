import type { ResearchApiCall, ResearchRoundSummary } from '../../src/types/research';
import type { CulinarySourceAccess } from '../../src/types/culinary';

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
const integer = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
/** Standard USD / 1M tokens; microUSD/token is numerically the same. Verified 2026-12-01. */
export const MODEL_PRICES: Record<string, { input: number; cached: number; output: number }> = {
  'gpt-6.2-astra': { input: 8, cached: 0.4, output: 40 },
  'gpt-6.2-sol': { input: 2, cached: 0.1, output: 10 },
  'gpt-6-luna': { input: 0.1, cached: 0.01, output: 0.5 },
  'gpt-5.4-mini': { input: 0.75, cached: 0.075, output: 4.5 },
};
export function usageCost(model: string, input: number, cached: number, output: number, searches: number) {
  const rates = MODEL_PRICES[model];
  if (!rates) throw new ResearchLimitError('unknown_model_price');
  return Math.ceil(Math.max(0, input - cached) * rates.input + Math.min(input, cached) * rates.cached + output * rates.output + searches * 10000);
}
export function responseText(payload: Obj) {
  const output = Array.isArray(payload.output) ? payload.output : [];
  return output.flatMap((item) => Array.isArray(obj(item).content) ? obj(item).content as unknown[] : []).filter((part) => obj(part).type === 'output_text').map((part) => String(obj(part).text ?? '')).join('\n');
}
export function responseSources(payload: Obj) {
  const sources = new Map<string, { url: string; title: string; access: CulinarySourceAccess }>();
  const opened = new Set<string>();
  const sourceUrl = (value: unknown) => {
    try {
      if (typeof value !== 'string' || value.length > 500) return null;
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      url.hash = '';
      return url;
    } catch { return null; }
  };
  for (const raw of Array.isArray(payload.output) ? payload.output : []) {
    const item = obj(raw);
    const action = obj(item.action);
    const found = item.type === 'web_search_call' ? action.sources : [];
    if (item.type === 'web_search_call' && item.status === 'completed' && action.type === 'open_page') {
      const target = sourceUrl(action.url);
      if (target) {
        opened.add(target.href);
        if (!sources.has(target.href)) sources.set(target.href, { url: target.href, title: target.hostname, access: 'search_result' });
      }
    }
    const annotations = (Array.isArray(item.content) ? item.content : []).flatMap((content) => Array.isArray(obj(content).annotations) ? obj(content).annotations as unknown[] : []).filter((annotation) => obj(annotation).type === 'url_citation');
    for (const source of [...(Array.isArray(found) ? found : []), ...annotations]) {
      const link = obj(source);
      const url = sourceUrl(link.url);
      if (!url) continue;
      const title = typeof link.title === 'string' && link.title.trim() ? link.title.slice(0, 180) : sources.get(url.href)?.title ?? url.hostname;
      sources.set(url.href, { url: url.href, title, access: 'search_result' });
    }
  }
  for (const source of sources.values()) {
    if (!opened.has(source.url)) continue;
    const url = new URL(source.url);
    const video = /(^|\.)youtube\.com$|^youtu\.be$/.test(url.hostname);
    const explicitTranscript = /(?:transcript|captions?|timedtext)/i.test(url.pathname) && /transcript|captions?|ondertiteling/i.test(source.title);
    source.access = explicitTranscript ? 'video_transcript' : video ? 'video_metadata' : 'web_page';
  }
  return [...sources.values()];
}
export class ResearchLimitError extends Error { constructor(public code: string) { super(code); } }
export class ResearchClient {
  private readonly deadline: number;
  constructor(private key: string, public round: ResearchRoundSummary, private persist: (round: ResearchRoundSummary) => Promise<void>, private fetcher: typeof fetch = fetch) {
    this.deadline = Date.parse(round.startedAt) + round.settings.maxSeconds * 1000;
  }
  remainingMs() { return this.deadline - Date.now(); }
  async save() { this.round.updatedAt = new Date().toISOString(); await this.persist(this.round); }
  async call(stage: string, model: string, input: Obj, maxOutput: number, maxSearches = 0): Promise<Obj> {
    const settings = this.round.settings;
    if (this.remainingMs() < 1500) throw new ResearchLimitError('time_limit');
    if (this.round.calls.length >= settings.maxApiCalls) throw new ResearchLimitError('call_limit');
    if (this.round.calls.some((call) => call.uncertainCost)) throw new ResearchLimitError('usage_unavailable');
    const usedOutput = this.round.calls.reduce((sum, call) => sum + (call.outputTokens ?? 0), 0);
    const usedSearches = this.round.calls.reduce((sum, call) => sum + call.webSearchCalls, 0);
    const usedInput = this.round.calls.reduce((sum, call) => sum + (call.inputTokens ?? 0), 0);
    const searchCap = Math.max(0, Math.min(maxSearches, settings.maxWebSearchCalls - usedSearches));
    const inputUpperBound = new TextEncoder().encode(JSON.stringify(input)).length + 1000 + searchCap * 4500;
    const outputCap = Math.min(maxOutput, settings.maxOutputTokens - usedOutput);
    if (outputCap < 500) throw new ResearchLimitError('output_token_limit');
    if (usedInput + inputUpperBound > settings.maxInputTokens) throw new ResearchLimitError('input_token_limit');
    if (maxSearches && !searchCap) throw new ResearchLimitError('web_search_limit');
    const reserve = usageCost(model, inputUpperBound, 0, outputCap, searchCap);
    if (this.round.actualCostMicrousd + reserve > this.round.reservedCostMicrousd) throw new ResearchLimitError('round_cost_limit');
    const started = Date.now();
    const call: ResearchApiCall = { id: crypto.randomUUID(), stage, model, startedAt: new Date().toISOString(), durationMs: 0, status: 'incomplete', responseId: null, inputTokens: null, cachedInputTokens: null, outputTokens: null, reasoningTokens: null, webSearchCalls: 0, estimatedCostMicrousd: reserve, uncertainCost: true, errorCode: null };
    this.round.calls.push(call);
    // Persist the possible charge BEFORE sending: timeout/crash does not turn a paid call free.
    this.round.actualCostMicrousd += reserve; this.round.uncertainCost = true;
    await this.save();
    try {
      const body = { model, store: false, max_output_tokens: outputCap, ...(model.startsWith('gpt-6') ? { reasoning: { effort: 'low' } } : {}), ...input,
        ...(maxSearches ? { max_tool_calls: searchCap, tools: [{ type: 'web_search', search_context_size: 'low' }], include: ['web_search_call.action.sources'] } : {}) };
      const response = await this.fetcher('https://api.openai.com/v1/responses', { method: 'POST', headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(1, Math.min(75000, this.remainingMs() - 500))) });
      if (!response.ok) { call.status = 'failed'; call.errorCode = `http_${response.status}`; throw new ResearchLimitError(call.errorCode); }
      const payload = obj(await response.json());
      const usage = obj(payload.usage);
      call.responseId = typeof payload.id === 'string' ? payload.id : null;
      call.webSearchCalls = (Array.isArray(payload.output) ? payload.output : []).filter((item) => obj(item).type === 'web_search_call').length;
      if (typeof usage.input_tokens === 'number' && typeof usage.output_tokens === 'number') {
        call.inputTokens = integer(usage.input_tokens); call.outputTokens = integer(usage.output_tokens);
        call.cachedInputTokens = integer(obj(usage.input_tokens_details).cached_tokens);
        call.reasoningTokens = integer(obj(usage.output_tokens_details).reasoning_tokens);
        call.estimatedCostMicrousd = usageCost(model, call.inputTokens, call.cachedInputTokens, call.outputTokens, call.webSearchCalls);
        call.uncertainCost = false;
        this.round.actualCostMicrousd += call.estimatedCostMicrousd - reserve;
      }
      const refused = (Array.isArray(payload.output) ? payload.output : []).some((item) => (Array.isArray(obj(item).content) ? obj(item).content as unknown[] : []).some((content) => obj(content).type === 'refusal'));
      call.status = refused ? 'refused' : payload.status === 'completed' ? 'completed' : 'incomplete';
      if (call.status !== 'completed') throw new ResearchLimitError(`response_${call.status}`);
      return payload;
    } catch (error) {
      if (call.status === 'incomplete') { call.status = 'failed'; call.errorCode = error instanceof ResearchLimitError ? error.code : 'request_unavailable'; }
      throw error;
    } finally {
      call.durationMs = Date.now() - started;
      this.round.uncertainCost = this.round.calls.some((item) => item.uncertainCost);
      await this.save();
    }
  }
}
