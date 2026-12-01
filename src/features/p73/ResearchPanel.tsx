import { useState } from 'react';
import { ExternalLink, RefreshCw, Search, Settings2 } from 'lucide-react';
import { RESEARCH_MODELS, researchSettingsSchema } from '../../lib/foodPlanner/researchSettings';
import type { FoodPlannerController } from '../../state/useFoodPlanner';
import type { ResearchApiCall, ResearchPhase, ResearchRoundSummary, ResearchSettings } from '../../types/research';
import { Notice, Spinner, Stat } from './ui';

const PHASE_LABELS: Record<ResearchPhase, string> = {
  claimed: 'Ronde gestart', researching: 'Recepten onderzoeken', synthesizing: 'Recepten uitwerken',
  comparing: 'Menu’s vergelijken', pricing: 'Picnic-prijzen controleren', winner_committed: 'Menu opgeslagen',
  cart_sync: 'Mandje bijwerken', completed: 'Afgerond', blocked: 'Actie nodig', failed: 'Mislukt',
};
const CALL_LABELS: Record<ResearchApiCall['status'], string> = { completed: 'Afgerond', failed: 'Mislukt', incomplete: 'Onvolledig', refused: 'Geen antwoord' };
const dollars = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 3 });
const dateTime = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const number = new Intl.NumberFormat('nl-NL');

function usd(micro: number) { return dollars.format(micro / 1_000_000); }
function when(value: string | null | undefined) {
  if (!value) return 'Nog niet bekend';
  const date = new Date(value.length === 10 ? `${value}T12:00:00+01:00` : value);
  return Number.isNaN(date.getTime()) ? 'Nog niet bekend' : dateTime.format(date);
}
function nextRun(value: string | null, hour: number) {
  if (!value) return 'Nog niet bekend';
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? 'Nog niet bekend' : `${new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short' }).format(date)} om ${String(hour).padStart(2, '0')}:00`;
}
function tokens(calls: ResearchApiCall[], field: 'inputTokens' | 'cachedInputTokens' | 'outputTokens') {
  if (!calls.length || calls.some((call) => call[field] == null)) return 'Onbekend';
  return number.format(calls.reduce((sum, call) => sum + (call[field] ?? 0), 0));
}
function sourceHref(value: string) {
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null; } catch { return null; }
}

function RoundDetails({ round }: { round: ResearchRoundSummary }) {
  const models = [...new Set(round.calls.map((call) => call.model))];
  const selected = round.candidates.find((candidate) => candidate.id === round.selectedCandidateId);
  return (
    <details style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 16 }}>{when(round.startedAt)} · {PHASE_LABELS[round.phase]} · {usd(round.actualCostMicrousd)}</summary>
      <div className="p73-stack" style={{ gap: 14, marginTop: 14 }}>
        <div className="stat-row">
          <Stat label="Receptkandidaten" value={number.format(round.recipesConsidered)} hint={`${round.recipesAccepted} gevalideerd`} />
          <Stat label="Vergeleken menu’s" value={number.format(round.candidates.length)} hint={`${round.candidates.filter((candidate) => candidate.pricedAt != null).length} met prijscontrole`} />
          <Stat label="Webzoekacties" value={number.format(round.calls.reduce((sum, call) => sum + call.webSearchCalls, 0))} />
          <Stat label="API-aanroepen" value={number.format(round.calls.length)} />
        </div>
        <p className="muted" style={{ margin: 0 }}>Modellen: {models.join(', ') || 'geen modelaanroep geregistreerd'}. Invoer: {tokens(round.calls, 'inputTokens')} tokens; waarvan uit cache: {tokens(round.calls, 'cachedInputTokens')}. Uitvoer: {tokens(round.calls, 'outputTokens')} tokens, inclusief eventuele redeneertokens.</p>
        {round.uncertainCost ? <Notice tone="info" title="Kosten zijn deels onzeker">Een aanroep heeft geen volledige verbruiksinformatie teruggegeven. De getoonde bedragen zijn schattingen.</Notice> : null}
        {round.limitReason ? <Notice tone="warn" title="Onderzoek begrensd">{round.limitReason}</Notice> : null}
        {selected ? <div><h3 style={{ margin: '0 0 8px' }}>Geselecteerd menu</h3><ul style={{ margin: 0, paddingLeft: 20 }}>{[...new Set(selected.mealNames)].map((name) => <li key={name}>{name}</li>)}</ul></div> : null}
        {round.candidates.length ? <details><summary style={{ cursor: 'pointer', fontSize: 16 }}>Menuvergelijking</summary><ul className="diff-list" style={{ marginTop: 10 }}>{round.candidates.map((candidate, index) => <li key={candidate.id}>
          <span>{candidate.id === selected?.id ? 'Geselecteerd menu' : `Menu ${index + 1}`}<br /><small className="muted">{candidate.eligible ? `Score ${number.format(candidate.score)} · variatie ${number.format(candidate.variety)}` : 'Voldoet nog niet aan alle menucriteria'}</small></span>
          <span>{candidate.foodDrinkCostCents == null ? 'Geen prijscontrole' : `${euro.format(candidate.foodDrinkCostCents / 100)} · ${candidate.priceSource === 'picnic' ? 'Picnic' : 'demo'}`}{candidate.unavailableCount ? <><br /><small className="muted">{candidate.unavailableCount} ontbrekend</small></> : null}</span>
        </li>)}</ul></details> : null}
        {round.calls.length ? <details><summary style={{ cursor: 'pointer', fontSize: 16 }}>Uitgevoerde onderzoeksstappen</summary><ul className="diff-list" style={{ marginTop: 10 }}>{round.calls.map((call) => <li key={call.id}><span>{call.stage}<br /><small className="muted">{call.model} · {Math.round(call.durationMs / 1000)} sec.</small></span><span>{CALL_LABELS[call.status]}<br />{usd(call.estimatedCostMicrousd)}</span></li>)}</ul></details> : null}
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 16 }}>Geraadpleegde bronnen ({round.sources.length})</summary>
          {round.sources.length ? <ul style={{ margin: '10px 0 0', paddingLeft: 20, lineHeight: 1.7 }}>{round.sources.map((source, index) => {
            const href = sourceHref(source.url);
            return <li key={`${source.searchCallId}_${index}`} style={{ overflowWrap: 'anywhere' }}>{href ? <a href={href} target="_blank" rel="noreferrer noopener">{source.title || new URL(href).hostname} <ExternalLink size={12} aria-hidden="true" /></a> : <span>Bronlink niet beschikbaar</span>}</li>;
          })}</ul> : <p className="muted">Geen geraadpleegde webbronnen geregistreerd.</p>}
        </details>
        {round.notes.length ? <ul style={{ margin: 0, paddingLeft: 20 }} className="muted">{round.notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
      </div>
    </details>
  );
}

type NumberField = { key: keyof ResearchSettings; label: string; min: number; max: number; step?: number };
const LIMIT_FIELDS: NumberField[] = [
  { key: 'maxSeconds', label: 'Maximale duur per ronde (seconden)', min: 30, max: 600 },
  { key: 'maxApiCalls', label: 'Maximale API-aanroepen', min: 2, max: 10 },
  { key: 'maxWebSearchCalls', label: 'Maximale webzoekacties', min: 1, max: 16 },
  { key: 'maxInputTokens', label: 'Invoertokens per ronde', min: 5000, max: 150000, step: 1000 },
  { key: 'maxOutputTokens', label: 'Uitvoertokens per ronde', min: 2000, max: 40000, step: 1000 },
  { key: 'searchRounds', label: 'Onderzoeksrondes per uitvoering', min: 1, max: 4 },
  { key: 'maxCandidateRecipes', label: 'Maximaal uit te werken recepten', min: 4, max: 18 },
  { key: 'maxCandidatePlans', label: 'Maximaal te vergelijken menu’s', min: 2, max: 10 },
  { key: 'maxPricedPlans', label: 'Menu’s met Picnic-prijscontrole', min: 2, max: 5 },
];

function SettingsForm({ settings, planner }: { settings: ResearchSettings; planner: FoodPlannerController }) {
  const [feedback, setFeedback] = useState<{ good: boolean; text: string } | null>(null);
  return (
    <form className="p73-form" onSubmit={async (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const numeric = (key: string) => Number(fields.get(key));
      const proposed = {
        ...settings,
        ...Object.fromEntries(LIMIT_FIELDS.map((field) => [field.key, numeric(field.key)])),
        enabled: fields.has('enabled'), intervalDays: numeric('intervalDays'), localHour: numeric('localHour'),
        researchModel: String(fields.get('researchModel')), synthesisModel: String(fields.get('synthesisModel')),
        perRoundBudgetMicrousd: Math.round(numeric('perRoundBudgetUsd') * 1_000_000),
        monthlyBudgetMicrousd: Math.round(numeric('monthlyBudgetUsd') * 1_000_000), updatedAt: new Date().toISOString(),
      };
      const parsed = researchSettingsSchema.safeParse(proposed);
      if (!parsed.success) { setFeedback({ good: false, text: 'Controleer de ingevulde onderzoeksinstellingen en limieten.' }); return; }
      if (parsed.data.maxPricedPlans > parsed.data.maxCandidatePlans) { setFeedback({ good: false, text: 'Het aantal prijscontroles kan niet hoger zijn dan het aantal menu’s.' }); return; }
      setFeedback(null);
      const result = await planner.saveResearchSettings(parsed.data);
      if (result && result.outcome !== 'failed') setFeedback({ good: true, text: 'Onderzoeksinstellingen opgeslagen.' });
    }}>
      <label className="switch"><span>Automatisch onderzoek<p>Gebruik de opgeslagen voorkeuren voor de volgende geplande onderzoeksronde.</p></span><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /></label>
      <div className="p73-fields">
        <label className="p73-field">Frequentie<select name="intervalDays" defaultValue={settings.intervalDays}><option value={3}>Elke 3 kalenderdagen</option><option value={2}>Elke 2 kalenderdagen</option></select></label>
        <label className="p73-field">Startuur (Amsterdam)<input required type="number" min={0} max={23} name="localHour" defaultValue={settings.localHour} /></label>
        <label className="p73-field">Onderzoeksmodel<select name="researchModel" defaultValue={settings.researchModel}>{RESEARCH_MODELS.map((model) => <option key={model} value={model}>{model}</option>)}</select></label>
        <label className="p73-field">Model voor uitwerking<select name="synthesisModel" defaultValue={settings.synthesisModel}>{RESEARCH_MODELS.map((model) => <option key={model} value={model}>{model}</option>)}</select></label>
        <label className="p73-field">Kostenlimiet per ronde (USD)<input required type="number" inputMode="decimal" min={0.1} max={10} step={0.1} name="perRoundBudgetUsd" defaultValue={settings.perRoundBudgetMicrousd / 1_000_000} /></label>
        <label className="p73-field">Kostenlimiet per maand (USD)<input required type="number" inputMode="decimal" min={0.1} max={100} step={0.1} name="monthlyBudgetUsd" defaultValue={settings.monthlyBudgetMicrousd / 1_000_000} /></label>
      </div>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 16, fontWeight: 650 }}>Uitvoeringslimieten</summary>
        <div className="p73-fields" style={{ marginTop: 14 }}>{LIMIT_FIELDS.map((field) => <label key={field.key} className="p73-field">{field.label}<input required type="number" inputMode="numeric" min={field.min} max={field.max} step={field.step ?? 1} name={field.key} defaultValue={String(settings[field.key])} /></label>)}</div>
        <p className="muted">Uitvoertokens omvatten ook redeneertokens. Kosten en aanroepen worden door de server bijgehouden; je OpenAI-tegoed wordt hier niet uitgelezen.</p>
      </details>
      <p className="muted" style={{ margin: 0 }}>Astra is de sterkste onderzoeksoptie; Sol of Luna kan de uitwerking doen. Kosten staan in Amerikaanse dollars en zijn schattingen op basis van geregistreerd verbruik.</p>
      {feedback ? <Notice tone={feedback.good ? 'good' : 'warn'} title={feedback.text} /> : null}
      <button type="submit" className="p73-btn primary" disabled={planner.busy != null}>{planner.busy === 'research_settings' ? <Spinner /> : <Settings2 size={16} />}Bewaar onderzoeksinstellingen</button>
    </form>
  );
}

export function ResearchPanel({ planner, settingsOnly = false }: { planner: FoodPlannerController; settingsOnly?: boolean }) {
  const status = planner.researchStatus;
  const rounds = [...(status?.rounds ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const latest = rounds[0];
  const running = planner.busy === 'research' || status?.runInProgress === true;
  return (
    <article className="p73-card" aria-busy={planner.researchLoading || running}>
      <div className="p73-card-head">
        <div><p className="p73-kicker">{settingsOnly ? 'Onderzoeksinstellingen' : 'Je persoonlijke chef'}</p><h2>{settingsOnly ? 'Modellen en grenzen' : 'Online maaltijdonderzoek'}</h2><p>{settingsOnly ? 'Stel kwaliteit, frequentie en kosten in.' : latest ? PHASE_LABELS[latest.phase] : 'Nog geen onderzoeksronde geregistreerd.'}</p></div>
        {!settingsOnly ? <button type="button" className="p73-btn ghost small" aria-label="Onderzoeksstatus vernieuwen" disabled={planner.researchLoading} onClick={() => void planner.refreshResearch()}>{planner.researchLoading ? <Spinner /> : <RefreshCw size={17} />}</button> : null}
      </div>
      {planner.researchError ? <Notice tone="warn" title={planner.researchError} /> : null}
      {!status ? <p className="muted">{planner.researchLoading ? 'Onderzoeksgegevens ophalen…' : 'Log in en synchroniseer je account om je onderzoeksinstellingen en resultaten te bekijken.'}</p> : settingsOnly ? <SettingsForm key={status.settings.updatedAt} settings={status.settings} planner={planner} /> : (
        <div className="p73-stack" style={{ gap: 16 }}>
          <div className="stat-row">
            <Stat label="Laatste onderzoek" value={latest ? when(latest.finishedAt ?? latest.startedAt) : 'Nog niet uitgevoerd'} />
            <Stat label="Volgend onderzoek" value={status.settings.enabled ? nextRun(status.nextRunDate, status.settings.localHour) : 'Uitgeschakeld'} hint="Europe/Amsterdam" />
            <Stat label="Kosten deze maand" value={usd(status.monthlyCostMicrousd)} hint={`limiet ${usd(status.settings.monthlyBudgetMicrousd)}${status.reservedCostMicrousd ? ` · ${usd(status.reservedCostMicrousd)} gereserveerd` : ''}`} />
            <Stat label="Laatste rondkosten" value={latest ? usd(latest.actualCostMicrousd) : '—'} hint="geschat, USD" />
          </div>
          {!status.openAIConfigured ? <Notice tone="warn" title="OpenAI is niet geconfigureerd">Online onderzoek heeft de serverinstelling OPENAI_API_KEY nodig. Je bestaande recepten blijven beschikbaar.</Notice> : null}
          <p className="muted" style={{ margin: 0 }}>{status.scheduler.verified ? `Uitvoering bij gesloten app is door de server bevestigd.${status.scheduler.lastScheduledAt ? ` Laatste geplande uitvoering: ${when(status.scheduler.lastScheduledAt)}.` : ''}` : 'Automatisch onderzoek bij gesloten app is nog niet door de server bevestigd. Je kunt onderzoek handmatig starten.'}</p>
          <div className="p73-row">
            <button type="button" className="p73-btn primary" disabled={planner.busy != null || running || !status.openAIConfigured} onClick={() => void planner.runResearch(true)}>{running ? <Spinner /> : <Search size={16} />}{running ? 'Onderzoek loopt…' : 'Start nieuw onderzoek'}</button>
            <span className="muted">Maximaal {usd(status.settings.perRoundBudgetMicrousd)} per ronde · instellingen bij Food Planner → Instellingen.</span>
          </div>
          {rounds.slice(0, 5).map((round) => <RoundDetails key={round.id} round={round} />)}
        </div>
      )}
    </article>
  );
}
