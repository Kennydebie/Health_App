import type { AppData } from '../../types/models';
import { addDays, dailyWeights, dayIndex } from './weightTrend';

export const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

/** A weekly appointment within the app; it does not request notification permissions. */
export function weeklyCheckIn(data: AppData, today: string) {
  const weekday = Math.max(0, Math.min(6, Math.trunc(data.metabolicSettings.weighInWeekday ?? 1)));
  const todayWeekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const appointment = addDays(today, -((todayWeekday - weekday + 7) % 7));
  const lastDate = dailyWeights(data.measurements).filter((item) => item.date <= today).at(-1)?.date ?? null;
  const completed = lastDate !== null && lastDate >= appointment;
  const due = !completed && (todayWeekday === weekday || lastDate === null || dayIndex(today) - dayIndex(lastDate) >= 7);
  return { due, completed, lastDate, nextDate: completed ? addDays(appointment, 7) : due ? today : addDays(appointment, 7), weekdayLabel: WEEKDAYS[weekday] };
}
