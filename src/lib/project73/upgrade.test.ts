import { describe, expect, it } from 'vitest';
import { createSeedData } from '../../data/seed';
import { createInitialData } from '../../data/initialData';
import { migrateAppData } from '../appDataMigration';
import { validateAppData, mergeAppData } from '../appDataIntegrity';
import type { AppData } from '../../types/models';

function project75Payload(): AppData {
  const seed = createSeedData();
  const legacy = structuredClone(seed) as Partial<AppData> & AppData;
  for (const key of ['upgradeNotice', 'metabolicSettings', 'planningPreferences', 'mealPlans', 'customRecipes', 'favoriteRecipeIds', 'pantry', 'shoppingStatus'] as const) delete legacy[key];
  legacy.version = 12;
  legacy.profile = { ...legacy.profile, age: 29, goalWeightKg: 75, calorieTarget: 2100, proteinTarget: 170, carbTarget: 205, fatTarget: 67 };
  legacy.activeGoal = { ...legacy.activeGoal, name: 'Project 75', targetWeightKg: 75, targetRangeKg: [74.5, 75.5] };
  return legacy;
}

describe('Project 75 → Project 73 upgrade', () => {
  it('keeps the 75 kg goal and every history record', () => {
    const legacy = project75Payload();
    const upgraded = migrateAppData(legacy);
    expect(upgraded.version).toBe(15);
    expect(upgraded.profile.goalWeightKg).toBe(75);
    expect(upgraded.profile.age).toBe(30);
    expect(upgraded.activeGoal).toMatchObject({ targetWeightKg: 75 });
    expect(upgraded.metabolicSettings.previousGoalWeightKg).toBeNull();
    expect(upgraded.measurements.map((item) => item.id)).toEqual(expect.arrayContaining(legacy.measurements.filter((item) => !item.isDemo).map((item) => item.id)));
    expect(upgraded.foodLog).toHaveLength(legacy.foodLog.length);
    expect(upgraded.sessions).toHaveLength(legacy.sessions.length);
    expect(upgraded.mealPlans).toEqual([]);
    expect(upgraded.upgradeNotice?.changes.join(' ')).not.toContain('73 kg');
    expect(validateAppData(upgraded).valid).toBe(true);
  });

  it('replaces untouched Project 75 default targets with the new calculation', () => {
    const upgraded = migrateAppData(project75Payload());
    expect(upgraded.profile.calorieTarget).toBeLessThan(2100);
    expect(upgraded.profile.proteinTarget).toBeLessThan(170);
    expect(upgraded.upgradeNotice?.pendingTargets).toBeNull();
  });

  it('keeps targets the user edited and offers the suggestion for review', () => {
    const legacy = project75Payload();
    legacy.profile = { ...legacy.profile, calorieTarget: 1950, proteinTarget: 160 };
    const upgraded = migrateAppData(legacy);
    expect(upgraded.profile.calorieTarget).toBe(1950);
    expect(upgraded.profile.proteinTarget).toBe(160);
    expect(upgraded.upgradeNotice?.pendingTargets?.kcal).toBeGreaterThan(1500);
  });

  it('is idempotent and does not touch data that is already Project 73', () => {
    const once = migrateAppData(project75Payload());
    const twice = migrateAppData(structuredClone(once));
    expect(twice.profile).toEqual(once.profile);
    expect(twice.upgradeNotice).toEqual(once.upgradeNotice);
    const fresh = createInitialData();
    expect(fresh.version).toBe(15);
    expect(fresh.profile).toMatchObject({ age: 30, goalWeightKg: 75, calorieTarget: 1800, proteinTarget: 140 });
    expect(migrateAppData(fresh).upgradeNotice).toBeNull();
  });

  it('restores 75 kg when an earlier version had moved the goal to 73 kg automatically', () => {
    const v14 = { ...createSeedData(), version: 14 } as AppData;
    const auto = migrateAppData({ ...structuredClone(v14), version: 14 });
    const earlier: AppData = { ...auto, version: 14, profile: { ...auto.profile, goalWeightKg: 73 }, activeGoal: { ...auto.activeGoal, name: 'Project 73', targetWeightKg: 73, targetRangeKg: [72.5, 73.5] }, metabolicSettings: { ...auto.metabolicSettings, previousGoalWeightKg: 75, overrides: { ...auto.metabolicSettings.overrides, kcal: null, protein: null } } };
    const restored = migrateAppData(structuredClone(earlier));
    expect(restored.version).toBe(15);
    expect(restored.profile.goalWeightKg).toBe(75);
    expect(restored.activeGoal).toMatchObject({ targetWeightKg: 75, targetRangeKg: [74.5, 75.5] });
    expect(restored.metabolicSettings.previousGoalWeightKg).toBeNull();
    expect(restored.measurements).toHaveLength(earlier.measurements.length);
    // Runs once: a 73 kg goal chosen later (with 75 as milestone) is left alone.
    const chosen = migrateAppData({ ...structuredClone(restored), profile: { ...restored.profile, goalWeightKg: 73 }, metabolicSettings: { ...restored.metabolicSettings, previousGoalWeightKg: 75 } });
    expect(chosen.profile.goalWeightKg).toBe(73);
  });

  it('keeps a goal the user chose themselves when restoring', () => {
    const auto = migrateAppData(createInitialData());
    const own: AppData = { ...auto, version: 14, profile: { ...auto.profile, goalWeightKg: 72 }, metabolicSettings: { ...auto.metabolicSettings, previousGoalWeightKg: 75 } };
    expect(migrateAppData(own).profile.goalWeightKg).toBe(72);
  });

  it('merges meal plans by last update and unions favourites', () => {
    const base = createInitialData();
    const plan = { id: 'p1', startDate: '2026-11-02', days: 3, createdAt: '2026-11-02T08:00:00Z', updatedAt: '2026-11-02T08:00:00Z', generator: 'deterministic' as const, seed: 1, targets: { kcal: 1800, protein: 140 }, status: 'active' as const, meals: [] };
    const remote = { ...base, mealPlans: [{ ...plan, updatedAt: '2026-11-02T09:00:00Z', days: 7 }], favoriteRecipeIds: ['a'] };
    const local = { ...base, mealPlans: [plan], favoriteRecipeIds: ['b'] };
    const merged = mergeAppData(remote, local).data;
    expect(merged.mealPlans[0].days).toBe(7);
    expect(merged.favoriteRecipeIds.sort()).toEqual(['a', 'b']);
  });
});
