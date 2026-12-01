import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialData } from '../../data/initialData';
import { emptyMeasurementValues, migrateAppData } from '../../lib/appDataMigration';
import type { AppController } from '../../state/useAppData';
import { ProgressHub } from './ProgressHub';

function controller() { return { data: migrateAppData(createInitialData() as never), apply: vi.fn(), saveWeight: vi.fn() } as unknown as AppController; }
function render(app: AppController) { return renderToStaticMarkup(createElement(ProgressHub, { controller: app, tab: 'overview', setTab: vi.fn(), activeSessionId: null, setActiveSessionId: vi.fn(), onStartWorkout: vi.fn(), navigate: vi.fn() })); }
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-02T10:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });
describe('factual progress overview', () => {
  it('provides a gentle empty state without presenting a fake observed result', () => {
    const app = controller(); app.data.measurements = [];
    const html = render(app);
    expect(html).toContain('Een rustig begin');
    expect(html).toContain('Wanneer het vandaag past');
    expect(html).toContain('Nog geen vergelijking');
    expect(html).toContain('Een leeg vak is geen oordeel over je dag');
    expect(html).not.toContain('role="img"');
    expect(app.apply).not.toHaveBeenCalled();
  });
  it('labels observed weights and opt-in estimates separately and respects imperial display', () => {
    const app = controller(); app.data.profile.units = 'imperial';
    app.data.measurements = [{ ...emptyMeasurementValues, id: 'real-weight', source: 'manual', measuredAt: '2026-12-01T08:00:00Z', createdAt: '2026-12-01T08:00:00Z', weightKg: 88 }];
    const html = render(app);
    expect(html).toContain('194,0 lb');
    expect(html).toContain('Weging toevoegen in lb');
    expect(html).toContain('Toon de berekende planningslijn');
    expect(html).toContain('Geschatte doeldatum');
    expect(html).toContain('Periode gewichtstrend');
    expect(html).not.toContain('Weg van doel');
    expect(app.saveWeight).not.toHaveBeenCalled();
  });
});
