import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, friendlyError, type PlannerResult, type ResearchStatus } from '../lib/project73/api';
import { plannerState } from '../lib/foodPlanner/cycle';
import { decideRun, zonedParts } from '../lib/foodPlanner/schedule';
import { researchDueSlot } from '../lib/foodPlanner/researchSettings';
import type { AppController } from './useAppData';
import type { ResearchSettings } from '../types/research';

type PlannerBusy = 'run' | 'cart' | 'delivery' | 'research' | 'research_settings';

/**
 * Food planner server calls (plan now, update cart, approve delivery) plus the app-open fallback:
 * when the cycle is due and the scheduled run has not happened (cron unavailable), opening the app
 * starts it. The server de-duplicates, so the fallback can never plan twice.
 */
export function useFoodPlanner(controller: AppController) {
  const [busy, setBusy] = useState<PlannerBusy | null>(null);
  const busyRef = useRef(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'warn' | 'bad' | 'info'; text: string } | null>(null);
  const [researchStatus, setResearchStatus] = useState<ResearchStatus | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const statusRequest = useRef(0);
  const triedAppOpen = useRef(false);
  const { flushSync, adoptRemote, syncStatus } = controller;
  const signedIn = Boolean(controller.account) && syncStatus !== 'auth_required' && syncStatus !== 'local_only';

  const refreshResearch = useCallback(async (quiet = false) => {
    if (!signedIn) return;
    const requestId = ++statusRequest.current;
    if (!quiet) setResearchLoading(true);
    try {
      const result = await api.researchStatus();
      if (requestId !== statusRequest.current) return;
      setResearchStatus(result);
      setResearchError(null);
    } catch (error) {
      if (requestId === statusRequest.current) setResearchError(friendlyError(error));
    } finally {
      if (requestId === statusRequest.current) setResearchLoading(false);
    }
  }, [signedIn]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (signedIn) void refreshResearch();
      else { setResearchStatus(null); setResearchError(null); setResearchLoading(false); }
    }, 0);
    return () => { window.clearTimeout(timer); statusRequest.current += 1; };
  }, [refreshResearch, signedIn]);

  useEffect(() => {
    if ((busy !== 'research' && !researchStatus?.runInProgress) || !signedIn) return;
    const timer = window.setInterval(() => { void refreshResearch(true); }, 8000);
    return () => window.clearInterval(timer);
  }, [busy, refreshResearch, researchStatus?.runInProgress, signedIn]);

  const call = useCallback(async (kind: PlannerBusy, action: () => Promise<PlannerResult>, quiet = false) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(kind);
    if (!quiet) setMessage(null);
    try {
      const synced = await flushSync();
      if (!synced) {
        if (!quiet) setMessage({ tone: 'warn', text: 'Log in en zorg dat je gegevens gesynchroniseerd zijn om te plannen.' });
        return null;
      }
      const result = await action();
      if (result.snapshot) adoptRemote(result.snapshot);
      if (!quiet || result.outcome === 'created') setMessage({ tone: result.outcome === 'created' ? 'good' : result.outcome === 'failed' ? 'bad' : 'info', text: result.message });
      return result;
    } catch (error) {
      const payload = error instanceof ApiError ? error.payload as Partial<PlannerResult> : null;
      if (payload?.snapshot) adoptRemote(payload.snapshot);
      if (!quiet) setMessage({ tone: 'bad', text: payload?.message ?? friendlyError(error) });
      return null;
    } finally {
      busyRef.current = false;
      setBusy(null);
      void refreshResearch(true);
    }
  }, [adoptRemote, flushSync, refreshResearch]);

  const runNow = useCallback(() => call('run', () => api.plannerRun('manual')), [call]);
  const updateCart = useCallback((cycleId: string) => call('cart', () => api.plannerCart(cycleId)), [call]);
  const approveDelivery = useCallback((cycleId: string, slotId: string) => call('delivery', () => api.plannerDelivery(cycleId, slotId)), [call]);
  const runResearch = useCallback((force = false) => call('research', () => api.researchRun(force)), [call]);
  const saveResearchSettings = useCallback((settings: ResearchSettings) => call('research_settings', () => api.researchSettings(settings)), [call]);

  useEffect(() => {
    if (triedAppOpen.current || (syncStatus !== 'synced' && syncStatus !== 'conflict_resolved')) return;
    const state = plannerState(controller.data);
    const now = new Date();
    const canResearch = researchStatus?.openAIConfigured && state.researchSettings.enabled && state.settings.onlineRecipeSearch;
    const slot = canResearch ? researchDueSlot(now, state.settings.firstCycleDate, state.researchSettings) : null;
    const researchDue = slot && !researchStatus?.rounds.some((round) => round.dueSlot === 'research:' + slot);
    if (!decideRun(now, state.settings, state.cycles, 'app_open').run && !researchDue) return;
    if (canResearch && zonedParts(now).hour < state.researchSettings.localHour) return;
    // Deferred (and cancelled if data changes first) so the effect never sets state synchronously.
    const timer = window.setTimeout(() => {
      triedAppOpen.current = true;
      void call('run', () => api.plannerRun('app_open'), true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [call, controller.data, researchStatus, syncStatus]);

  return { busy, message, clearMessage: () => setMessage(null), runNow, updateCart, approveDelivery, researchStatus, researchLoading, researchError, refreshResearch, runResearch, saveResearchSettings };
}

export type FoodPlannerController = ReturnType<typeof useFoodPlanner>;
