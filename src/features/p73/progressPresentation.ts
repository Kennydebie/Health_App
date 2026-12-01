import type { BodyMeasurement, UserProfile } from '../../types/models';
import { addDays } from '../../lib/project73/weightTrend';
export const weightUnit = (units: UserProfile['units']) => units === 'imperial' ? 'lb' : 'kg';
export const displayWeight = (kg: number, units: UserProfile['units']) => units === 'imperial' ? kg * 2.2046226218 : kg;
export function weightText(kg: number | null | undefined, units: UserProfile['units'], digits = 1) {
  return kg == null ? '—' : `${displayWeight(kg, units).toLocaleString('nl-NL', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${weightUnit(units)}`;
}
/** Suggested weekly moment only; no saved schedule or notification is created. */
export function nextWeighDate(measurements: BodyMeasurement[], today: string) {
  const latest = measurements.filter((item) => !item.isDemo && item.weightKg != null && item.measuredAt && item.measuredAt.slice(0, 10) <= today).map((item) => item.measuredAt!.slice(0, 10)).sort().at(-1);
  const next = latest ? addDays(latest, 7) : today;
  return next < today ? today : next;
}
