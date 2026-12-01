import { useCallback, useState } from 'react';
import type { PlannerCycle } from '../types/foodPlanner';
import type { ShoppingPlan } from '../types/shopping';

export interface PlannerStatus { cycleStart: string; cycleEnd: string; nextCycleDate: string; enabled: boolean; cycle: PlannerCycle | null; shoppingPlan: ShoppingPlan | null; checkoutEnabled: boolean }
export function useFoodPlanner(flushSync: () => Promise<boolean>, refreshFromServer: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<PlannerStatus | null>(null);
  const execute = useCallback(async (action: string, body: unknown = {}) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (!await flushSync()) throw new Error('Je wijzigingen zijn nog niet veilig gesynchroniseerd. Meld je aan en probeer opnieuw.');
      const response = await fetch(`/api/food-planner/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      // Partial progress is persisted by the server, including actionable failure phases.
      await refreshFromServer();
      if (!response.ok) throw new Error(result.message ?? 'De planner kon deze stap niet afronden. Probeer opnieuw.');
      if (result.cycleStart) setStatus(result);
      return result as PlannerStatus;
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Er ging iets mis.'); }
    finally { setBusy(false); }
  }, [busy, flushSync, refreshFromServer]);
  return { busy, error, status, execute };
}
