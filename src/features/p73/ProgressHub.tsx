import { lazy, Suspense, useMemo, useState } from 'react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, ArrowRight, CalendarDays, Check, Target } from 'lucide-react';
import type { AppController } from '../../state/useAppData';
import type { Page } from '../../components/AppShell';
import type { SessionTemplateId } from '../../types/models';
import { PageSkeleton } from '../../components/Visuals';
import { toDateKey } from '../../lib/date';
import { updateMetabolicSettings } from '../../lib/project73/actions';
import { adherenceSummary, progressAssessment, targetRecommendation, weightOverview } from '../../lib/project73/selectors';
import { addDays, dayIndex, expectedWeightOn, mondayOf } from '../../lib/project73/weightTrend';
import { nlNumber, shortDate } from '../../lib/project73/format';
import { getNutritionTotals } from '../../lib/selectors';
import { QuickWeight } from './DashboardPage';
import { displayWeight, nextWeighDate, weightText, weightUnit } from './progressPresentation';
import './progressWellness.css';

const ProgressPage = lazy(() => import('../ProgressPage').then((module) => ({ default: module.ProgressPage })));
const WorkoutPage = lazy(() => import('../WorkoutPage').then((module) => ({ default: module.WorkoutPage })));
const CoachPage = lazy(() => import('../CoachPage').then((module) => ({ default: module.CoachPage })));
const TABS = [{ id: 'overview', label: 'Overzicht' }, { id: 'body', label: 'Metingen' }, { id: 'training', label: 'Training' }, { id: 'coach', label: 'Weekreflectie' }];

function Overview({ controller, onMeasurements }: { controller: AppController; onMeasurements: () => void }) {
  const { data } = controller;
  const today = toDateKey();
  const units = data.profile.units;
  const [range, setRange] = useState<'28' | '90' | 'all'>('90');
  const [projection, setProjection] = useState(false);
  const overview = useMemo(() => weightOverview(data, today), [data, today]);
  const assessment = useMemo(() => progressAssessment(data, today), [data, today]);
  const adherence = useMemo(() => adherenceSummary(data, today, 21), [data, today]);
  const recommendation = useMemo(() => targetRecommendation(data, today), [data, today]);
  const { progress, trend, weekly } = overview;
  const startKg = progress.startKg;
  const planStart = data.activeGoal.startDate;
  const unit = weightUnit(units);
  const from = range === 'all' ? trend[0]?.date ?? today : addDays(today, -Number(range));
  const chartData = useMemo(() => {
    if (!trend.length) return [];
    const first = from > trend[0].date ? from : trend[0].date;
    const forecast = overview.forecastDate && overview.forecastDate > today ? overview.forecastDate : addDays(today, 28);
    const last = projection ? (dayIndex(forecast) - dayIndex(today) > 120 ? addDays(today, 120) : forecast) : trend.at(-1)!.date;
    const byDate = new Map(trend.map((point) => [point.date, point]));
    const points: Array<{ date: string; label: string; weight?: number; trend?: number; planned?: number }> = [];
    for (let date = first; date <= last; date = addDays(date, 1)) {
      const point = byDate.get(date);
      const planned = projection && startKg != null && date >= planStart ? expectedWeightOn(date, planStart, startKg, overview.expectedKgPerWeek, data.profile.goalWeightKg) : undefined;
      if (point || date === last || planned != null && dayIndex(date) % 7 === 0) points.push({ date, label: shortDate(date), weight: point ? displayWeight(point.weightKg, units) : undefined, trend: point ? displayWeight(point.trendKg, units) : undefined, planned: planned == null ? undefined : displayWeight(planned, units) });
    }
    return points;
  }, [trend, from, projection, overview.forecastDate, overview.expectedKgPerWeek, today, startKg, planStart, data.profile.goalWeightKg, units]);
  const values = chartData.flatMap((point) => [point.weight, point.trend, point.planned]).filter((value): value is number => value != null);
  const latestWeek = weekly.at(-1);
  const previousWeek = weekly.at(-2);
  const change = latestWeek && previousWeek ? latestWeek.averageKg - previousWeek.averageKg : null;
  const weekStart = mondayOf(today);
  const strength = data.sessions.filter((session) => session.completedAt && session.date >= weekStart && session.date <= today).length;
  const walks = data.habits.filter((entry) => entry.date >= weekStart && entry.date <= today && entry.walk).length;
  const next = nextWeighDate(data.measurements, today);
  const weighed = new Set(trend.map((point) => point.date));
  const calendarStart = mondayOf(addDays(today, -27));
  const signed = (kg: number) => `${kg > 0 ? '+' : kg < 0 ? '−' : ''}${weightText(Math.abs(kg), units)}`;
  return <section className="page p73 p75-progress">
    <header className="p75-progress-heading"><p className="p75-progress-eyebrow">Jouw voortgang</p><h1>Ruimte voor jouw ritme.</h1><p>Een meting is een moment. De lijn over meerdere weken vertelt meer.</p></header>
    <div className="p75-progress-lead"><div className="p75-progress-reading"><span>Gewichtstrend</span><strong>{weightText(progress.currentKg, units)}</strong><p>{trend.length ? `${trend.length} meetdagen · laatste meting ${shortDate(trend.at(-1)!.date)}` : 'Je eerste meting vormt het begin van je eigen overzicht.'}</p>{progress.latestRawKg != null ? <small>Laatste weging {weightText(progress.latestRawKg, units)} · de trend vlakt schommelingen af</small> : null}</div><div className="p75-progress-moment"><CalendarDays size={21} aria-hidden="true" /><div><span>Je volgende weegmoment</span><h2>{next === today ? 'Wanneer het vandaag past' : shortDate(next)}</h2><p>Een week na je laatste weging, op een moment dat bij je past.</p>{units === 'imperial' ? <button type="button" className="p73-btn primary" onClick={onMeasurements}>Weging toevoegen in lb</button> : <QuickWeight controller={controller} />}</div></div></div>
    <article className="p75-progress-chart-section"><div className="p75-progress-section-head"><div><p className="p75-progress-eyebrow">De langere lijn</p><h2>Gewicht en trend</h2></div><div className="p75-progress-ranges" role="group" aria-label="Periode gewichtstrend">{([['28', '4 weken'], ['90', '3 maanden'], ['all', 'Alles']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)}>{label}</button>)}</div></div>
      {chartData.length ? <div className="p75-progress-chart" role="img" aria-label={`Gewichtstrend in ${unit}. Huidige trend ${weightText(progress.currentKg, units)}. Punten zijn opgeslagen wegingen.`}><ResponsiveContainer width="100%" height="100%"><ComposedChart data={chartData} margin={{ top: 16, right: 12, bottom: 8, left: -8 }}><CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="2 6" /><XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={36} /><YAxis domain={[values.length ? Math.floor(Math.min(...values) - .8) : 0, values.length ? Math.ceil(Math.max(...values) + .8) : 1]} tick={{ fill: 'var(--muted)', fontSize: 12 }} tickLine={false} axisLine={false} width={52} /><Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--text)' }} formatter={(value) => typeof value === 'number' ? `${nlNumber(value, 1)} ${unit}` : value} />{projection ? <ReferenceLine y={displayWeight(data.profile.goalWeightKg, units)} stroke="var(--muted)" strokeDasharray="3 6" /> : null}{projection ? <Line type="linear" dataKey="planned" name="Berekende planningslijn" stroke="var(--muted)" strokeDasharray="5 6" dot={false} strokeWidth={1.5} connectNulls isAnimationActive={false} /> : null}<Scatter dataKey="weight" name="Weging" fill="var(--muted)" isAnimationActive={false} /><Line type="monotone" dataKey="trend" name="Trend" stroke="var(--accent)" strokeWidth={3} dot={false} connectNulls isAnimationActive={false} /></ComposedChart></ResponsiveContainer></div> : <div className="p75-progress-empty"><Activity size={28} aria-hidden="true" /><h3>{trend.length ? 'Geen wegingen in deze periode' : 'Een rustig begin'}</h3><p>{trend.length ? 'Je eerdere metingen blijven bewaard.' : 'Voeg een meting toe wanneer het past. Ook met weinig gegevens blijft je overzicht beschikbaar.'}</p>{trend.length ? <button className="p73-btn secondary" type="button" onClick={() => setRange('all')}>Bekijk alle metingen</button> : null}</div>}
      <div className="p75-progress-chart-caption"><span><i /> Gemeten gewicht</span><span><i className="trend" /> Afgevlakte trend</span><label><input type="checkbox" checked={projection} onChange={(event) => setProjection(event.target.checked)} /> Toon de berekende planningslijn</label></div>{projection ? <p className="p75-progress-note">De stippellijn is een berekening uit je gekozen tempo, geen voorspelling van afzonderlijke wegingen.</p> : null}
    </article>
    <div className="p75-progress-two-column"><section className="p75-progress-week"><p className="p75-progress-eyebrow">Week voor week</p><h2>Kleine feiten, meer overzicht.</h2><dl><div><dt>Laatste weekgemiddelde</dt><dd>{latestWeek ? weightText(latestWeek.averageKg, units) : 'Nog geen gegevens'}</dd><small>{latestWeek ? `${latestWeek.count} meetdagen · week van ${shortDate(latestWeek.weekStart)}` : 'Verschijnt na je eerste meting'}</small></div><div><dt>Verandering tussen de laatste twee gemeten weken</dt><dd>{change == null ? 'Nog geen vergelijking' : signed(change)}</dd><small>Schommelingen horen bij een gewichtsverloop.</small></div><div><dt>Deze week vastgelegd</dt><dd>{strength} {strength === 1 ? 'krachttraining' : 'krachttrainingen'} · {walks} {walks === 1 ? 'wandeling' : 'wandelingen'}</dd><small>Alleen wat je zelf hebt opgeslagen.</small></div></dl></section><section className="p75-progress-journey"><p className="p75-progress-eyebrow">Je gekozen richting</p><h2>Stap voor stap.</h2><div className="p75-progress-journey-line" aria-hidden="true"><i style={{ width: `${progress.percent}%` }} /></div><div className="p75-progress-journey-labels"><span>Start<strong>{weightText(startKg, units)}</strong></span><span>Jouw doel<strong>{weightText(data.profile.goalWeightKg, units)}</strong></span></div>{startKg != null && progress.currentKg != null ? <p>Verschil met je gekozen start: <strong>{signed(progress.currentKg - startKg)}</strong>.</p> : <p>Je doel en meetgeschiedenis blijven bewaard, ook als je een periode niet meet.</p>}{progress.milestoneKg != null ? <p className="p75-progress-milestone"><Check size={17} aria-hidden="true" />{progress.milestoneReached ? 'Tussenstap vastgelegd' : 'Je gekozen tussenstap'} · {weightText(progress.milestoneKg, units)}</p> : null}<button type="button" className="p75-progress-text-button" onClick={onMeasurements}>Metingen en persoonlijke doelen <ArrowRight size={16} aria-hidden="true" /></button></section></div>
    <details className="p75-progress-disclosure"><summary>Weekgemiddelden en meetritme</summary><div className="p75-progress-two-column"><div><ul className="p75-progress-week-list">{weekly.slice(-12).reverse().map((week) => <li key={week.weekStart}><span>Week van {shortDate(week.weekStart)}<small>{week.count} meetdagen</small></span><strong>{weightText(week.averageKg, units)}</strong></li>)}</ul>{!weekly.length ? <p>Nog geen weekgemiddelden.</p> : null}</div><div><p className="p75-progress-note">Een stip markeert een weging, een streep een dag met opgeslagen inname. Een leeg vak is geen oordeel over je dag.</p><div className="calendar-grid">{['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((day) => <b key={day}>{day}</b>)}{Array.from({ length: 35 }, (_, index) => addDays(calendarStart, index)).map((date) => <span key={date} className={`${weighed.has(date) ? 'weighed' : ''} ${getNutritionTotals(data, date).calories > 0 ? 'eaten' : ''} ${date === today ? 'today' : ''}`} title={date}>{Number(date.slice(8))}</span>)}</div></div></div></details>
    <details className="p75-progress-disclosure"><summary>Inzichten en schattingen</summary><div className="p75-progress-two-column"><div><h3>{assessment.title}</h3><p>{assessment.message}</p>{assessment.actions.length ? <ul>{assessment.actions.map((action) => <li key={action}>{action}</li>)}</ul> : null}{assessment.calorieAdjustment ? <div className="p75-progress-proposal"><p>{assessment.calorieAdjustment.reason}</p><button type="button" className="p73-btn secondary" onClick={() => controller.apply(updateMetabolicSettings({ overrides: { ...data.metabolicSettings.overrides, kcal: data.profile.calorieTarget + (assessment.calorieAdjustment?.deltaKcal ?? 0) } }, today))}><Target size={16} aria-hidden="true" />Voorstel toepassen: {nlNumber(data.profile.calorieTarget + assessment.calorieAdjustment.deltaKcal)} kcal</button></div> : null}</div><dl className="p75-progress-detail-facts"><div><dt>Geschatte doeldatum</dt><dd>{overview.forecastDate ? shortDate(overview.forecastDate) : 'Nog geen schatting'}</dd><small>{overview.forecastBasis === 'observed' ? 'Berekend uit je langere trend; kan veranderen.' : 'Berekend uit je gekozen plan; geen gemeten resultaat.'}</small></div><div><dt>Trendverandering per week</dt><dd>{overview.rate28 ? `${weightText(-overview.rate28.kgPerWeek, units, 2)} per week` : 'Nog te weinig metingen'}</dd></div><div><dt>Inname in de laatste 3 weken</dt><dd>{adherence.averageKcal == null ? 'Geen opgeslagen inname' : `${nlNumber(adherence.averageKcal)} kcal gemiddeld`}</dd><small>{adherence.daysWithIntake} dagen met registraties; een registratie hoeft geen volledige dag te zijn.</small></div><div><dt>Bevestigde maaltijden</dt><dd>{adherence.eatenMeals} van {adherence.plannedMeals} geplande maaltijden</dd></div></dl></div>{recommendation.warnings.length ? <p className="p75-progress-note">{recommendation.warnings.map((warning) => warning.message).join(' ')}</p> : null}</details>
  </section>;
}

export function ProgressHub({ controller, tab, setTab, activeSessionId, setActiveSessionId, onStartWorkout }: { controller: AppController; tab: string; setTab: (tab: string) => void; activeSessionId: string | null; setActiveSessionId: (id: string | null) => void; onStartWorkout: (templateId: SessionTemplateId, date?: string) => void; navigate: (page: Page, sub?: string) => void }) {
  const active = TABS.some((item) => item.id === tab) ? tab : 'overview';
  return <div className="p75-progress-area"><nav className="page p75-progress-nav" aria-label="Voortgang">{TABS.map((item) => <button key={item.id} type="button" aria-current={active === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}>{item.label}</button>)}</nav>{active === 'overview' ? <Overview controller={controller} onMeasurements={() => setTab('body')} /> : <div className="p75-progress-details"><Suspense fallback={<PageSkeleton />}>{active === 'body' ? <ProgressPage controller={controller} /> : null}{active === 'training' ? <WorkoutPage controller={controller} activeSessionId={activeSessionId} setActiveSessionId={setActiveSessionId} onStartWorkout={onStartWorkout} /> : null}{active === 'coach' ? <CoachPage controller={controller} /> : null}</Suspense></div>}</div>;
}
