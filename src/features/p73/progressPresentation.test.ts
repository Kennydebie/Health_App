import { describe, expect, it } from 'vitest';
import { emptyMeasurementValues } from '../../lib/appDataMigration';
import { displayWeight, nextWeighDate, weightText } from './progressPresentation';

const measurement = (date: string, extra = {}) => ({ ...emptyMeasurementValues, id: date, measuredAt: `${date}T08:00:00Z`, weightKg: 88, source: 'manual' as const, createdAt: `${date}T08:00:00Z`, ...extra });
describe('progress presentation', () => {
  it('converts only the presentation and leaves unknown weights empty', () => {
    expect(weightText(88, 'metric')).toBe('88,0 kg');
    expect(weightText(88, 'imperial')).toBe('194,0 lb');
    expect(displayWeight(1, 'imperial')).toBeCloseTo(2.2046226);
    expect(weightText(null, 'metric')).toBe('—');
    expect(weightText(-.5, 'imperial')).toBe('-1,1 lb');
  });
  it('suggests a week after the latest real logged measurement, including a reading awaiting trend confirmation', () => {
    const readings = [measurement('2026-12-01', { excludedFromTrend: ['weightKg' as const] }), measurement('2026-12-10', { isDemo: true }), measurement('2026-12-12')];
    expect(nextWeighDate(readings, '2026-12-02')).toBe('2026-12-08');
  });
  it('does not present an overdue deadline and handles calendar weeks across daylight saving', () => {
    expect(nextWeighDate([], '2026-12-02')).toBe('2026-12-02');
    expect(nextWeighDate([measurement('2026-11-01')], '2026-12-02')).toBe('2026-12-02');
    expect(nextWeighDate([measurement('2026-03-27')], '2026-03-28')).toBe('2026-04-03');
  });
});
