import type { FoodPlannerSettings, PlanningCycle } from '../../types/foodPlanner';
import { addDays, dayIndex } from '../project73/weightTrend';

/**
 * Planning Scheduler. All dates are calendar dates in Europe/Amsterdam (YYYY-MM-DD).
 * Cycles start on settings.firstCycleDate and then every cycleLengthDays calendar days.
 */

const partsFormatter = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let existing = partsFormatter.get(timeZone);
  if (!existing) {
    existing = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    partsFormatter.set(timeZone, existing);
  }
  return existing;
}

export function zonedParts(instant: Date | string, timeZone = 'Europe/Amsterdam') {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(date).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

/** Calendar date in Amsterdam for an instant. */
export function amsterdamDate(instant: Date | string = new Date()) {
  return zonedParts(instant).date;
}

export function daysBetween(from: string, to: string) {
  return dayIndex(to) - dayIndex(from);
}

/** Start date of the cycle that contains `date`, or null before the first cycle. */
export function cycleStartFor(date: string, settings: Pick<FoodPlannerSettings, 'firstCycleDate' | 'cycleLengthDays'>): string | null {
  const offset = daysBetween(settings.firstCycleDate, date);
  if (offset < 0) return null;
  return addDays(settings.firstCycleDate, Math.floor(offset / settings.cycleLengthDays) * settings.cycleLengthDays);
}

export function nextCycleStart(date: string, settings: Pick<FoodPlannerSettings, 'firstCycleDate' | 'cycleLengthDays'>) {
  const current = cycleStartFor(date, settings);
  return current ? addDays(current, settings.cycleLengthDays) : settings.firstCycleDate;
}

export function cycleEnd(start: string, settings: Pick<FoodPlannerSettings, 'cycleLengthDays'>) {
  return addDays(start, settings.cycleLengthDays - 1);
}

export interface RunDecision {
  run: boolean;
  cycleStart: string | null;
  reason: 'due' | 'already_planned' | 'before_first_cycle' | 'too_late' | 'disabled';
  message: string;
}

/**
 * Decides whether a planning run should create a cycle now.
 * - Only the cycle that contains today is considered: missed cycles are never back-filled, so a
 *   closed app or a failed run never produces several overdue carts.
 * - A cycle that already exists is never planned again (duplicate protection; also enforced by a
 *   unique database row on the server).
 * - Automatic runs only plan a cycle on its first two days; a manual run always may.
 */
export function decideRun(now: Date, settings: FoodPlannerSettings, cycles: Pick<PlanningCycle, 'id'>[], trigger: PlanningCycle['trigger']): RunDecision {
  if (trigger !== 'manual' && !settings.autoPlan) return { run: false, cycleStart: null, reason: 'disabled', message: 'Automatisch plannen staat uit.' };
  const today = amsterdamDate(now);
  const start = cycleStartFor(today, settings);
  if (!start) return { run: false, cycleStart: null, reason: 'before_first_cycle', message: `De eerste cyclus begint op ${settings.firstCycleDate}.` };
  if (cycles.some((cycle) => cycle.id === start)) return { run: false, cycleStart: start, reason: 'already_planned', message: 'Deze cyclus is al gepland.' };
  if (trigger !== 'manual' && daysBetween(start, today) > 1) {
    return { run: false, cycleStart: start, reason: 'too_late', message: `De cyclus van ${start} is gemist; de volgende begint op ${nextCycleStart(today, settings)}. Plan handmatig als je nu toch boodschappen wilt.` };
  }
  return { run: true, cycleStart: start, reason: 'due', message: 'Nieuwe cyclus.' };
}

/** All cycle start dates between two dates (inclusive), for display and tests. */
export function cycleStartsBetween(from: string, to: string, settings: Pick<FoodPlannerSettings, 'firstCycleDate' | 'cycleLengthDays'>) {
  const result: string[] = [];
  let current = cycleStartFor(from, settings) ?? settings.firstCycleDate;
  if (current < from) current = addDays(current, settings.cycleLengthDays);
  while (current <= to) {
    result.push(current);
    current = addDays(current, settings.cycleLengthDays);
  }
  return result;
}
