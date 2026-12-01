import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, friendlyError, type PlannerResult } from '../lib/project73/api';
import { plannerState } from '../lib/foodPlanner/cycle';
import { decideRun } from '../lib/foodPlanner/schedule';
import type { AppController } from './useAppData';

/**
 * Food planner server calls (plan now, update cart, approve delivery) plus the app-open fallback:
 * when the cycle is due and the scheduled run has not happened (cron unavailable), opening the app
 * starts it. The server de-duplicates, so the fallback can never plan twice.
 */
export function useFoodPlanner(controller: AppController) {
  const [busy, setBusy] = useState<null | 'run' | 'cart' | 'delivery'>(null);
  const [message, setMessage] = useState<{ tone: 'good' | 'warn' | 'bad' | 'info'; text: string } | null>(null);
  const triedAppOpen = useRef(false);
  const { flushSync, adoptRemote, syncStatus } = controller;

  const call = useCallback(async (kind: 'run' | 'cart' | 'delivery', action: () => Promise<PlannerResult>, quiet = false) => {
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
      setBusy(null);
    }
  }, [adoptRemote, flushSync]);

  const runNow = useCallback(() => call('run', () => api.plannerRun('manual')), [call]);
  const updateCart = useCallback((cycleId: string) => call('cart', () => api.plannerCart(cycleId)), [call]);
  const approveDelivery = useCallback((cycleId: string, slotId: string) => call('delivery', () => api.plannerDelivery(cycleId, slotId)), [call]);

  useEffect(() => {
    if (triedAppOpen.current || (syncStatus !== 'synced' && syncStatus !== 'conflict_resolved')) return;
    const state = plannerState(controller.data);
    if (!decideRun(new Date(), state.settings, state.cycles, 'app_open').run) { triedAppOpen.current = true; return; }
    // Deferred (and cancelled if data changes first) so the effect never sets state synchronously.
    const timer = window.setTimeout(() => {
      triedAppOpen.current = true;
      void call('run', () => api.plannerRun('app_open'), true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [call, controller.data, syncStatus]);

  return { busy, message, clearMessage: () => setMessage(null), runNow, updateCart, approveDelivery };
}

export type FoodPlannerController = ReturnType<typeof useFoodPlanner>;
