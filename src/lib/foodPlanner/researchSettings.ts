import { z } from 'zod';
import type { ResearchSettings } from '../../types/research';
import { amsterdamDate, daysBetween } from './schedule';
import { addDays } from '../project73/weightTrend';

export const DEFAULT_RESEARCH_SETTINGS: ResearchSettings = {
  enabled: true, intervalDays: 3, localHour: 8,
  researchModel: 'gpt-6.2-astra', synthesisModel: 'gpt-6.2-sol',
  searchRounds: 2, maxApiCalls: 6, maxWebSearchCalls: 8,
  maxInputTokens: 60000, maxOutputTokens: 18000, maxSeconds: 240,
  perRoundBudgetMicrousd: 2_000_000, monthlyBudgetMicrousd: 20_000_000,
  maxCandidateRecipes: 12, maxCandidatePlans: 6, maxPricedPlans: 3,
  updatedAt: '2026-12-01T00:00:00Z',
};
export const RESEARCH_MODELS = ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.4-mini'] as const;
export const researchSettingsSchema = z.object({
  enabled: z.boolean(), intervalDays: z.union([z.literal(2), z.literal(3)]),
  localHour: z.number().int().min(0).max(23),
  researchModel: z.enum(RESEARCH_MODELS), synthesisModel: z.enum(RESEARCH_MODELS),
  searchRounds: z.number().int().min(1).max(4), maxApiCalls: z.number().int().min(2).max(10),
  maxWebSearchCalls: z.number().int().min(1).max(16), maxInputTokens: z.number().int().min(5000).max(150000),
  maxOutputTokens: z.number().int().min(2000).max(40000), maxSeconds: z.number().int().min(30).max(600),
  perRoundBudgetMicrousd: z.number().int().min(100000).max(10_000_000),
  monthlyBudgetMicrousd: z.number().int().min(100000).max(100_000_000),
  maxCandidateRecipes: z.number().int().min(4).max(18), maxCandidatePlans: z.number().int().min(2).max(10),
  maxPricedPlans: z.number().int().min(2).max(5), updatedAt: z.string().max(40),
});
export function normalizeResearchSettings(value: unknown): ResearchSettings {
  const raw = value && typeof value === 'object' ? value : {};
  const parsed = researchSettingsSchema.safeParse({ ...DEFAULT_RESEARCH_SETTINGS, ...raw });
  return parsed.success ? parsed.data : { ...DEFAULT_RESEARCH_SETTINGS };
}
export function researchDueSlot(now: Date, anchor: string, settings: ResearchSettings) {
  const today = amsterdamDate(now);
  const days = daysBetween(anchor, today);
  return days < 0 ? null : addDays(anchor, Math.floor(days / settings.intervalDays) * settings.intervalDays);
}
export function nextResearchDate(now: Date, anchor: string, settings: ResearchSettings, lastSlot?: string | null) {
  const slot = researchDueSlot(now, anchor, settings);
  return !slot ? anchor : lastSlot === slot ? addDays(slot, settings.intervalDays) : slot;
}
