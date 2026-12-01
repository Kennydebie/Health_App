import { useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { Activity, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Check, Droplets, Gauge, Info, Scale, ShieldCheck, Target, TrendingDown } from 'lucide-react';
import {
  BMI_REFERENCE,
  BODY_METRIC_LABELS,
  BODY_METRIC_UNITS,
  bodyFatReferenceRange,
  formatMeasurementDate,
  hasBodyComposition,
  latestBodyComposition,
  metricChange,
  metricSeries,
  sortedMeasurements,
  targetWeightAtBodyFat,
} from '../lib/bodyMeasurements';
import type { AppController } from '../state/useAppData';
import type { BodyGoalSettings, BodyMeasurement, BodyMetricKey } from '../types/models';
import { WeightProgressPlan } from './WeightProgressPlan';
import { displayWeight, weightText, weightUnit } from './p73/progressPresentation';

interface Props { controller: AppController; }

const PRIMARY_METRICS: BodyMetricKey[] = ['weightKg', 'bodyFatPercent', 'fatMassKg', 'fatFreeMassKg', 'muscleMassKg', 'visceralFatIndex'];
const SECONDARY_METRICS: BodyMetricKey[] = ['bmi', 'musclePercent', 'skeletalMusclePercent', 'bodyWaterPercent', 'subcutaneousFatPercent', 'boneMassKg', 'proteinPercent', 'bmrKcal', 'bodyAge'];

function round(value: number | null, digits = 1) {
  return value == null ? '—' : value.toFixed(digits);
}

function changeLabel(value: number | null, unit: string) {
  if (value == null) return 'Nog een meting nodig';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}${unit ? ` ${unit}` : ''}`;
}

function TrendIcon({ value }: { value: number | null }) {
  if (value == null || value === 0) return <ArrowRight size={15} />;
  return value < 0 ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />;
}

function valueFor(measurement: BodyMeasurement | undefined, metric: BodyMetricKey) {
  const value = measurement?.[metric];
  return typeof value === 'number' ? value : null;
}

function targetLabel(metric: BodyMetricKey, goals: BodyGoalSettings, goalWeightKg: number, baseline?: BodyMeasurement, units: 'metric' | 'imperial' = 'metric') {
  if (metric === 'weightKg') return `${weightText(goalWeightKg, units)} gekozen doel`;
  if (metric === 'bodyFatPercent') return `${goals.bodyFatTargetMinPercent}–${goals.bodyFatTargetMaxPercent}% persoonlijk doel`;
  if (metric === 'fatMassKg' && baseline?.fatFreeMassKg != null) {
    const targetWeight = targetWeightAtBodyFat(baseline.fatFreeMassKg, goals.bodyFatPersonalTargetPercent);
    return targetWeight == null ? 'Na eerste meting' : `≈ ${weightText(targetWeight - baseline.fatFreeMassKg, units)} bij je doel`;
  }
  if (metric === 'fatFreeMassKg') return goals.fatFreeMassTargetKg == null ? 'Volgt na eerste meting' : `${weightText(goals.fatFreeMassTargetKg, units)} behouden`;
  if (metric === 'muscleMassKg') return goals.muscleMassTargetKg == null ? 'Volgt na eerste meting' : `${weightText(goals.muscleMassTargetKg, units)} behouden`;
  return 'Index van apparaat';
}

export function BodyCompositionDashboard({ controller }: Props) {
  const { data, updateBodyGoals, confirmMeasurementMetric } = controller;
  const [goalDraft, setGoalDraft] = useState(data.bodyGoals);
  const measurements = useMemo(() => sortedMeasurements(data.measurements), [data.measurements]);
  const composition = measurements.filter(hasBodyComposition);
  const latest = latestBodyComposition(data.measurements);
  const baseline = composition[0];
  const previous = composition.length > 1 ? composition.at(-2) : undefined;
  const bodyFatReference = bodyFatReferenceRange(data.profile.age, data.profile.sex);
  const fatQuality = (() => {
    if (!baseline || !latest || baseline.id === latest.id || baseline.weightKg == null || latest.weightKg == null || baseline.fatMassKg == null || latest.fatMassKg == null || baseline.fatFreeMassKg == null || latest.fatFreeMassKg == null) return null;
    const weight = latest.weightKg - baseline.weightKg;
    const fat = latest.fatMassKg - baseline.fatMassKg;
    const lean = latest.fatFreeMassKg - baseline.fatFreeMassKg;
    const status = weight < 0 && fat < 0 && lean >= -1 ? 'Volgens je apparaat daalde de vetmassa en bleef de vetvrije massa ongeveer gelijk.' : weight < 0 && lean < -1 ? 'Ook de geschatte vetvrije massa veranderde. Vergelijk meerdere metingen onder gelijke omstandigheden.' : 'Deze apparaatmetingen geven nog geen duidelijke richting.';
    return { weight, fat, lean, status };
  })();

  return <div className="body-dashboard">
    {!latest ? <><section className="card body-empty p75-health-empty"><Scale size={25} aria-hidden="true" /><div><h2>Meer context, wanneer jij dat wilt.</h2><p>Je gewichtsmetingen blijven bewaard. Een FitDays-screenshot kan daar vet- en spierschattingen van je apparaat aan toevoegen.</p></div></section><details className="p75-health-disclosure"><summary>Je plan en berekende doellijn</summary><WeightProgressPlan controller={controller} /></details></> : <>
      <section className="card body-summary">
        <div className="body-summary__lead"><p className="eyebrow">Laatste meting · {formatMeasurementDate(latest.measuredAt, false)}</p><h2>{weightText(latest.weightKg, data.profile.units)}</h2><span>{round(latest.bodyFatPercent)}% vet · {weightText(latest.fatMassKg, data.profile.units)} geschatte vetmassa</span></div>
        <div className="body-summary__metrics"><span><small>Vetvrije massa</small><strong>{weightText(latest.fatFreeMassKg, data.profile.units)}</strong></span><span><small>Spiermassa</small><strong>{weightText(latest.muscleMassKg, data.profile.units)}</strong></span><span><small>Lichaamsvocht</small><strong>{round(latest.bodyWaterPercent)}%</strong></span><span><small>Metingen</small><strong>{composition.length}</strong></span></div>
        <div className="body-summary__quality"><ShieldCheck size={18} /><p><strong>{composition.length === 1 ? 'Eén meting' : 'Vergelijking beschikbaar'}</strong>{composition.length === 1 ? 'Voeg nog een meting toe onder vergelijkbare omstandigheden om te vergelijken.' : `Gewichtsverschil met de vorige meting: ${weightText(latest.weightKg != null && previous?.weightKg != null ? latest.weightKg - previous.weightKg : null, data.profile.units)}. Lichaamssamenstelling van je weegschaal is een schatting. Vergelijk metingen onder gelijke omstandigheden.`}</p></div>
      </section>

      <details className="p75-health-disclosure"><summary>Je plan en berekende doellijn</summary><WeightProgressPlan controller={controller} /></details>

      <details className="p75-health-disclosure"><summary>Lichaamssamenstelling en apparaatschattingen</summary><p className="p75-progress-note">Deze waarden komen uit je opgeslagen metingen. Kijk naar meerdere weken; één verschil is geen beoordeling van je gezondheid.</p><section className="body-kpi-grid" aria-label="Lichaamssamenstelling">
        {PRIMARY_METRICS.map((item) => {
          const currentRaw = valueFor(latest, item);
          const current = currentRaw != null && item.endsWith('Kg') ? displayWeight(currentRaw, data.profile.units) : currentRaw;
          const initialRaw = valueFor(baseline, item);
          const initial = initialRaw != null && item.endsWith('Kg') ? displayWeight(initialRaw, data.profile.units) : initialRaw;
          const previousRaw = metricChange(data.measurements, item);
          const previousChange = previousRaw != null && item.endsWith('Kg') ? displayWeight(previousRaw, data.profile.units) : previousRaw;
          const fourWeekRaw = metricChange(data.measurements, item, 28);
          const fourWeekChange = fourWeekRaw != null && item.endsWith('Kg') ? displayWeight(fourWeekRaw, data.profile.units) : fourWeekRaw;
          const spark = metricSeries(data.measurements, item).slice(-8).map((point) => ({ value: point.value }));
          const isMass = item.endsWith('Kg');
           const trendText = previousChange == null ? 'Nog geen vergelijking' : previousChange === 0 ? 'Gelijk aan vorige meting' : previousChange < 0 ? 'Lager dan vorige meting' : 'Hoger dan vorige meting';
          const positionText = item === 'weightKg' && current != null ? `${Math.max(0, current - displayWeight(data.profile.goalWeightKg, data.profile.units)).toFixed(1)} ${weightUnit(data.profile.units)} tot je gekozen doel`
            : item === 'bodyFatPercent' && current != null ? current > data.bodyGoals.bodyFatTargetMaxPercent ? 'Boven je persoonlijke doelbereik' : current < data.bodyGoals.bodyFatTargetMinPercent ? 'Onder je persoonlijke doelbereik' : 'Binnen je persoonlijke doelbereik'
              : item === 'fatFreeMassKg' || item === 'muscleMassKg' ? 'Vergelijk met je start' : item === 'visceralFatIndex' ? 'Positie volgens apparaat' : 'Ten opzichte van je start';
          return <article className="card body-kpi" key={item}>
            <header><span>{BODY_METRIC_LABELS[item]}</span><span className="body-info" title={`${BODY_METRIC_LABELS[item]} komt uit je laatst opgeslagen meting. Referenties en persoonlijke doelen geven context en vormen geen diagnose.`}><Info size={15} aria-hidden="true" /></span></header>
            <div className="body-kpi__value"><strong>{round(current)} <small>{isMass ? weightUnit(data.profile.units) : BODY_METRIC_UNITS[item]}</small></strong><span className="p75-measurement-delta"><TrendIcon value={previousChange} /> {trendText}</span></div>
            <span className="body-kpi__position">Context · {positionText}</span>
            <div className="body-spark"><ResponsiveContainer width="100%" height="100%"><AreaChart data={spark}><defs><linearGradient id={`spark-${item}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".35"/><stop offset="1" stopColor="var(--accent)" stopOpacity="0"/></linearGradient></defs><Area type="monotone" dataKey="value" stroke="var(--accent)" fill={`url(#spark-${item})`} strokeWidth={2} isAnimationActive={false}/></AreaChart></ResponsiveContainer></div>
            <dl><div><dt>Start</dt><dd>{round(initial)} {isMass ? weightUnit(data.profile.units) : BODY_METRIC_UNITS[item]}</dd></div><div><dt>Doel / bereik</dt><dd>{targetLabel(item, data.bodyGoals, data.profile.goalWeightKg, baseline, data.profile.units)}</dd></div><div><dt>Vorige meting</dt><dd>{changeLabel(previousChange, isMass ? weightUnit(data.profile.units) : BODY_METRIC_UNITS[item])}</dd></div><div><dt>4 weken</dt><dd>{changeLabel(fourWeekChange, isMass ? weightUnit(data.profile.units) : BODY_METRIC_UNITS[item])}</dd></div></dl>
            <footer>Gemeten {formatMeasurementDate(latest.measuredAt, false)}</footer>
          </article>;
        })}
      </section>

      <section className="body-detail-grid">
        <article className="card fat-quality"><h2>Veranderingen in samenstelling</h2>{fatQuality ? <><div><span><small>Gewicht</small><strong>{weightText(fatQuality.weight, data.profile.units)}</strong></span><span><small>Vetmassa</small><strong>{weightText(fatQuality.fat, data.profile.units)}</strong></span><span><small>Vetvrije massa</small><strong>{weightText(fatQuality.lean, data.profile.units)}</strong></span></div><p><TrendingDown size={17}/>{fatQuality.status}</p></> : <div className="empty-state compact"><Gauge size={28}/><h3>Twee metingen nodig</h3><p>Meet nog eens onder vergelijkbare omstandigheden om te vergelijken.</p></div>}</article>
        <article className="card secondary-estimates"><h2>FitDays-schattingen</h2><div>{SECONDARY_METRICS.filter((item) => valueFor(latest, item) != null).map((item) => <span key={item}><small>{BODY_METRIC_LABELS[item]}</small><strong>{item.endsWith('Kg') ? weightText(valueFor(latest, item), data.profile.units) : `${round(valueFor(latest, item))} ${BODY_METRIC_UNITS[item]}`}</strong></span>)}</div><p><Info size={16}/> Dit zijn schattingen van je weegschaal. “Visceraal vet” is een index van het apparaat, geen kilo’s of procenten.</p></article>
      </section></details>
    </>}

    <details className="card body-goals">
      <summary><span><Target size={19}/><strong>Lichaamsdoelen</strong><small>Pas lichaamsdoelen aan zonder je voedingsdoelen te wijzigen</small></span></summary>
      <form onSubmit={(event) => { event.preventDefault(); updateBodyGoals(goalDraft); }}><label>Eerste tussenstap<div><input type="number" step="0.1" min="5" max="60" value={goalDraft.bodyFatCheckpointPercent} onChange={(event) => setGoalDraft((current) => ({ ...current, bodyFatCheckpointPercent: Number(event.target.value) }))}/><span>% vet</span></div></label><label>Doelbereik<div><input aria-label="Minimum vetpercentage" type="number" step="0.1" min="5" max="60" value={goalDraft.bodyFatTargetMinPercent} onChange={(event) => setGoalDraft((current) => ({ ...current, bodyFatTargetMinPercent: Number(event.target.value) }))}/><span>tot</span><input aria-label="Maximum vetpercentage" type="number" step="0.1" min="5" max="60" value={goalDraft.bodyFatTargetMaxPercent} onChange={(event) => setGoalDraft((current) => ({ ...current, bodyFatTargetMaxPercent: Number(event.target.value) }))}/><span>%</span></div></label><label>Persoonlijk vetpercentagedoel<div><input type="number" step="0.1" min="5" max="60" value={goalDraft.bodyFatPersonalTargetPercent} onChange={(event) => setGoalDraft((current) => ({ ...current, bodyFatPersonalTargetPercent: Number(event.target.value) }))}/><span>%</span></div></label><label>Tailledoel<div><input type="number" step="0.1" min="40" max="200" placeholder="Optioneel" value={goalDraft.waistTargetCm ?? ''} onChange={(event) => setGoalDraft((current) => ({ ...current, waistTargetCm: event.target.value ? Number(event.target.value) : null }))}/><span>cm</span></div></label><button className="primary-button" type="submit"><Check size={17}/> Lichaamsdoelen opslaan</button></form>
    </details>

    <details className="p75-health-disclosure"><summary>Meetgeschiedenis</summary><section className="card measurement-history body-history"><div className="section-title"><div><h2>Meetgeschiedenis</h2></div><span>{measurements.length} {measurements.length === 1 ? 'meting' : 'metingen'}</span></div>{measurements.length ? <div className="measurement-history-list">{[...measurements].reverse().map((measurement) => <article key={measurement.id}><span className={`measurement-source ${measurement.source === 'manual' ? 'manual' : ''}`}>{measurement.source === 'manual' ? <Scale size={15}/> : <Activity size={15}/>}</span><div><strong>{formatMeasurementDate(measurement.measuredAt)}</strong><small>{measurement.source === 'manual' ? 'Handmatig ingevoerd' : 'FitDays-screenshot'} · opgeslagen {formatMeasurementDate(measurement.createdAt, false)}</small>{measurement.excludedFromTrend?.length ? <span className="outlier-note"><AlertTriangle size={13}/> Ongebruikelijke verandering uitgesloten van {measurement.excludedFromTrend.map((item) => BODY_METRIC_LABELS[item]).join(', ')} trend <button type="button" onClick={() => measurement.excludedFromTrend?.forEach((item) => confirmMeasurementMetric(measurement.id, item))}>Bevestigen & meetellen</button></span> : null}</div><dl><div><dt>Gewicht</dt><dd>{weightText(measurement.weightKg, data.profile.units)}</dd></div><div><dt>Vetpercentage</dt><dd>{round(measurement.bodyFatPercent)}%</dd></div><div><dt>Spiermassa</dt><dd>{weightText(measurement.muscleMassKg, data.profile.units)}</dd></div><div><dt>Taille</dt><dd>{round(measurement.waistCircumferenceCm)} cm</dd></div></dl></article>)}</div> : <div className="empty-state compact"><Scale size={28}/><h3>Nog geen metingen</h3><p>Upload een FitDays-screenshot of vul je gewicht in om te beginnen.</p></div>}</section>

    </details><section className="body-guidance">
      <article className="card"><Droplets size={20}/><div><h3>Meet steeds op dezelfde manier</h3><p>Gebruik voor vergelijkbare metingen hetzelfde apparaat, op hetzelfde tijdstip en met vergelijkbaar drinken, eten en sporten. Wekelijks vergelijken zegt meer dan dagelijkse schommelingen.</p></div></article>
      <details className="card"><summary><span><Info size={19}/><strong>Bronnen & beperkingen</strong></span></summary><p><a href={bodyFatReference.url} target="_blank" rel="noreferrer">{bodyFatReference.source}</a>: bevolkingsreferentie voor leeftijd en geslacht ({bodyFatReference.ageBracket}, {bodyFatReference.sex}: circa {bodyFatReference.min}–{bodyFatReference.max}%). {bodyFatReference.limitations}</p><p><a href={BMI_REFERENCE.url} target="_blank" rel="noreferrer">{BMI_REFERENCE.source}</a>: BMI-indeling voor volwassenen. {BMI_REFERENCE.limitations}</p><p><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC13197919/" target="_blank" rel="noreferrer">Richtlijnen bio-impedantie (BIA)</a>: schattingen hangen af van het apparaat en gelijke omstandigheden. Project 75 toont trends en brongegevens; het stelt geen diagnoses.</p></details>
    </section>
  </div>;
}
