import type { FreezerPortion } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';
import { addDays } from '../project73/weightTrend';
import { daysBetween } from './schedule';

/**
 * Freezer and leftovers. Conservative food-safety assumptions (no optimistic shelf lives):
 * - cooked leftovers in the fridge: eat within 2 days;
 * - home-cooked frozen meals: plan within 60 days (fish dishes 30 days);
 * - a portion is only planned when the user confirmed it within the last 45 days, otherwise the
 *   app asks first, so it never keeps assuming a portion that may already be eaten.
 */
export const FRIDGE_LEFTOVER_DAYS = 2;
export const FREEZER_DAYS = 60;
export const FREEZER_FISH_DAYS = 30;
export const FREEZER_RECONFIRM_DAYS = 45;

export function freezerDaysFor(recipe: Pick<Recipe, 'mainProtein' | 'tags'>) {
  return recipe.tags.includes('vis') || recipe.mainProtein === 'zalmfilet' || recipe.mainProtein === 'kabeljauw' || recipe.mainProtein === 'garnalen' ? FREEZER_FISH_DAYS : FREEZER_DAYS;
}

let counter = 0;
export function freezerId() {
  counter = (counter + 1) % 100_000;
  return `frz_${Date.now().toString(36)}_${counter.toString(36)}`;
}

export function freezePortions(freezer: FreezerPortion[], recipe: Recipe, portions: number, preparedOn: string, now: string): FreezerPortion[] {
  if (portions <= 0 || !recipe.freezable) return freezer;
  return [...freezer, {
    id: freezerId(),
    recipeId: recipe.id,
    name: recipe.name,
    portions,
    preparedOn,
    frozenOn: now.slice(0, 10),
    useBy: addDays(preparedOn, freezerDaysFor(recipe)),
    status: 'frozen',
    confirmedAt: now,
    updatedAt: now,
  }];
}

export type FreezerAction = 'eaten' | 'discarded' | 'confirm';
export function updatePortion(freezer: FreezerPortion[], id: string, action: FreezerAction, now: string): FreezerPortion[] {
  return freezer.map((portion) => {
    if (portion.id !== id) return portion;
    if (action === 'confirm') return { ...portion, confirmedAt: now, updatedAt: now };
    const remaining = portion.portions - 1;
    if (action === 'eaten' && remaining > 0) return { ...portion, portions: remaining, status: 'frozen', plannedMealId: undefined, updatedAt: now };
    return { ...portion, portions: action === 'eaten' ? 0 : portion.portions, status: action, plannedMealId: undefined, updatedAt: now };
  });
}

export interface FreezerCheck { portion: FreezerPortion; plannable: boolean; needsConfirmation: boolean; expired: boolean; daysLeft: number }

export function freezerChecks(freezer: FreezerPortion[], today: string): FreezerCheck[] {
  return freezer.filter((portion) => portion.status === 'frozen' && portion.portions > 0).map((portion) => {
    const daysLeft = daysBetween(today, portion.useBy);
    const expired = daysLeft < 0;
    const needsConfirmation = daysBetween(portion.confirmedAt.slice(0, 10), today) > FREEZER_RECONFIRM_DAYS;
    return { portion, expired, needsConfirmation, daysLeft, plannable: !expired && !needsConfirmation };
  }).sort((a, b) => a.daysLeft - b.daysLeft);
}

/** The freezer portion to plan this cycle: the one closest to its date, at most one per cycle. */
export function freezerPortionToPlan(freezer: FreezerPortion[], firstMealDate: string) {
  return freezerChecks(freezer, firstMealDate).find((check) => check.plannable && check.daysLeft >= 3)?.portion ?? null;
}
