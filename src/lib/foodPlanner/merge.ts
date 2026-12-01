import type { FoodPlannerState } from '../../types/foodPlanner';
import { normalizeFoodPlanner } from './state';

function byKey<T>(remote: T[], local: T[], keyOf: (item: T) => string, stamp: (item: T) => string) {
  const map = new Map(remote.map((item) => [keyOf(item), item]));
  for (const item of local) {
    const existing = map.get(keyOf(item));
    if (!existing || stamp(item) >= stamp(existing)) map.set(keyOf(item), item);
  }
  return [...map.values()];
}

/**
 * Merges two versions of the food planner (another device, or a scheduled server run that wrote
 * while the app was open). Records are merged per id; the newest version of a record wins.
 */
export function mergeFoodPlanner(remoteInput: unknown, localInput: unknown): FoodPlannerState {
  const remote = normalizeFoodPlanner(remoteInput);
  const local = normalizeFoodPlanner(localInput);
  return {
    version: 1,
    settings: local.settings,
    taste: local.taste.updatedAt >= remote.taste.updatedAt ? local.taste : remote.taste,
    cycles: byKey(remote.cycles, local.cycles, (item) => item.id, (item) => item.updatedAt).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    history: byKey(remote.history, local.history, (item) => item.id, (item) => item.updatedAt),
    inventory: byKey(remote.inventory, local.inventory, (item) => item.itemId, (item) => item.updatedAt),
    questions: byKey(remote.questions, local.questions, (item) => item.id, (item) => item.answeredAt ?? item.createdAt),
    freezer: byKey(remote.freezer, local.freezer, (item) => item.id, (item) => item.updatedAt),
    feedback: byKey(remote.feedback, local.feedback, (item) => item.id, (item) => item.createdAt),
    signals: byKey(remote.signals, local.signals, (item) => item.id, (item) => item.at),
    staplesSetupDone: remote.staplesSetupDone || local.staplesSetupDone,
    runs: byKey(remote.runs, local.runs, (item) => `${item.at}|${item.cycleStart}`, (item) => item.at).sort((a, b) => a.at.localeCompare(b.at)),
    importedPurchaseIds: [...new Set([...remote.importedPurchaseIds, ...local.importedPurchaseIds])],
    researchSettings: local.researchSettings.updatedAt >= remote.researchSettings.updatedAt ? local.researchSettings : remote.researchSettings,
  };
}
