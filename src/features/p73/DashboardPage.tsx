import { useState } from 'react';
import { ArrowDownUp, ArrowRight, Check, ChevronDown, Clock3, Dumbbell, Scale, ShoppingBasket, UtensilsCrossed } from 'lucide-react';
import type { Page } from '../../components/AppShell';
import { isStrengthTemplate, sessionOption } from '../../lib/adaptivePlanner';
import { toDateKey } from '../../lib/date';
import { replacePlannerMeal } from '../../lib/foodPlanner/actions';
import { plannerState } from '../../lib/foodPlanner/cycle';
import { dayLabel, euro, kg, nlNumber, servingsLabel, shortDate } from '../../lib/project73/format';
import { acceptSuggestedTargets, createPlan, dismissUpgradeNotice, recalculateTargets, replacePlannedMeal } from '../../lib/project73/actions';
import { SLOT_LABELS } from '../../lib/project73/mealPlanner';
import { actualDayTotals, findMeal, mealDetails, mealsOn, plannedDayTotals, plannedDaysAhead, weightOverview } from '../../lib/project73/selectors';
import type { FoodPlannerController } from '../../state/useFoodPlanner';
import type { AppController } from '../../state/useAppData';
import type { ShoppingController } from '../../state/useShopping';
import type { SessionTemplateId } from '../../types/models';
import type { MealSlot, PlannedMeal } from '../../types/project73';
import { MealRow } from './MealRow';
import { PlannerImage } from './PlannerImage';
import { RecipeDetails } from './RecipeDetails';
import { Notice } from './ui';
import './todayEditorial.css';

function greeting(hour: number) {
  if (hour < 6) return 'Goedenacht';
  if (hour < 12) return 'Goedemorgen';
  if (hour < 18) return 'Goedemiddag';
  return 'Goedenavond';
}

const slotEndsAt: Record<MealSlot, number> = { breakfast: 11, lunch: 15, snack: 18, dinner: 24 };
const editorialDate = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function upcomingMeal(meals: PlannedMeal[], hour: number) {
  const planned = meals.filter((meal) => meal.status === 'planned').sort((left, right) => slotEndsAt[left.slot] - slotEndsAt[right.slot]);
  return planned.find((meal) => hour < slotEndsAt[meal.slot]) ?? planned[0];
}

export function QuickWeight({ controller, compact = false }: { controller: AppController; compact?: boolean }) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState(false);
  const numeric = Number(value.trim().replace(',', '.'));
  const valid = numeric >= 30 && numeric <= 300;
  return (
    <form className="p73-row p75-quick-weight" onSubmit={(event) => {
      event.preventDefault();
      if (!valid) return;
      const today = toDateKey();
      controller.saveWeight(today, Math.round(numeric * 10) / 10);
      controller.apply(recalculateTargets(today));
      setValue('');
      setSaved(true);
    }}>
      <label className="p73-field">
        {compact ? null : 'Gewicht van vandaag'}
        <input inputMode="decimal" placeholder="bijv. 84,9" value={value} onChange={(event) => { setValue(event.target.value); setSaved(false); }} aria-label="Gewicht in kilogram" />
      </label>
      <button type="submit" className="p73-btn primary" disabled={!valid}>Opslaan</button>
      {saved ? <span className="p75-quick-weight__saved" role="status"><Check size={15} aria-hidden="true" />Weging opgeslagen</span> : null}
    </form>
  );
}

interface DashboardPageProps {
  controller: AppController;
  shopping: ShoppingController;
  planner: FoodPlannerController;
  navigate: (page: Page, sub?: string) => void;
  onStartWorkout: (templateId: SessionTemplateId, date?: string) => void;
}

export function DashboardPage({ controller, shopping, planner, navigate, onStartWorkout }: DashboardPageProps) {
  const { data } = controller;
  const [openMealId, setOpenMealId] = useState<string | null>(null);
  const [unavailableReplacement, setUnavailableReplacement] = useState<string | null>(null);
  const today = toDateKey();
  const hour = new Date().getHours();
  const meals = mealsOn(data, today);
  const future = plannedDaysAhead(data, today);
  const nextDate = future.find((date) => date > today);
  const lead = upcomingMeal(meals, hour) ?? (nextDate ? upcomingMeal(mealsOn(data, nextDate), 0) : undefined);
  const leadDetails = lead ? mealDetails(data, lead) : null;
  const leadKey = lead ? `${lead.id}:${lead.recipeId}` : null;
  const canReplaceLead = !!lead && !lead.locked && !lead.fromFreezerId && !lead.leftoverOfMealId && lead.status === 'planned';
  const openMeal = openMealId ? findMeal(data, openMealId)?.meal : null;
  const openDetails = openMeal ? mealDetails(data, openMeal) : null;
  const name = data.profile.name.trim().split(/\s+/)[0];
  const { progress } = weightOverview(data, today);
  const planned = plannedDayTotals(data, today);
  const actual = actualDayTotals(data, today);
  const plannerData = plannerState(data);
  const questions = plannerData.questions.filter((question) => !question.answer).length;
  const upgrade = data.upgradeNotice && !data.upgradeNotice.dismissed ? data.upgradeNotice : null;
  const shoppingSummary = data.shoppingStatus;
  const training = data.trainingPlanner.dailyPlans.find((plan) => plan.date === today);
  const trainingToday = training && training.status !== 'completed' && isStrengthTemplate(training.selectedSessionTemplateId)
    ? sessionOption(data.program, training.selectedSessionTemplateId)
    : null;

  const planMeals = () => {
    if (future.length && !window.confirm('Je huidige plan wordt vervangen. Gegeten en vastgezette maaltijden blijven staan. Doorgaan?')) return;
    controller.apply(createPlan(today, data.planningPreferences.horizonDays, today));
    navigate('plan', 'plan');
  };

  const replaceLead = () => {
    if (!lead || !canReplaceLead) return;
    const source = findMeal(data, lead.id);
    const inCycle = plannerData.cycles.some((cycle) => cycle.mealPlanId === source?.plan.id);
    const replace = inCycle ? replacePlannerMeal(lead.id) : replacePlannedMeal(lead.id, today);
    const updated = replace(data);
    if (findMeal(updated, lead.id)?.meal.recipeId === lead.recipeId) {
      setUnavailableReplacement(leadKey);
      return;
    }
    setUnavailableReplacement(null);
    controller.apply((current) => current === data ? updated : replace(current));
  };

  return (
    <section className="page p73 p75-today" aria-labelledby="p75-today-title">
      <header className="p75-today__intro">
        <p><time dateTime={today}>{editorialDate.format(new Date(`${today}T12:00:00`))}</time></p>
        <h1 id="p75-today-title">{greeting(hour)}{name ? `, ${name}` : ''}.</h1>
      </header>

      <article className="p75-today-hero">
        <div className="p75-today-hero__copy">
          {lead && leadDetails ? <>
            <p className="p75-today-hero__label">{lead.date === today ? 'Vandaag' : dayLabel(lead.date, today)} <span aria-hidden="true">·</span> {SLOT_LABELS[lead.slot]}</p>
            <h2 aria-live="polite">{leadDetails.recipe.name}</h2>
            <p className="p75-today-hero__meta">
              {lead.leftoverOfMealId ? <span>Restje opwarmen</span> : <span><Clock3 size={15} aria-hidden="true" />{leadDetails.recipe.prepMinutes} min</span>}
              <span>{servingsLabel(lead.servings)}</span>
            </p>
            <p className="p75-today-hero__nutrition">{nlNumber(leadDetails.nutrition.totals.kcal)} kcal · {nlNumber(leadDetails.nutrition.totals.protein)} g eiwit</p>
            <div className="p75-today-hero__actions">
              <button type="button" className="p73-btn primary" onClick={() => setOpenMealId(lead.id)}><UtensilsCrossed size={17} aria-hidden="true" />Bekijk recept</button>
              {canReplaceLead ? <button type="button" className="p73-btn ghost" onClick={replaceLead}><ArrowDownUp size={15} aria-hidden="true" />Vervang</button> : null}
            </div>
            {unavailableReplacement === leadKey ? <p role="status">Er is geen passend alternatief voor dit gerecht.</p> : null}
          </> : <>
            <h2>{meals.length ? 'Je menu voor vandaag staat erop.' : 'Wat staat er op het menu?'}</h2>
            <p>{meals.length ? 'Bekijk je planning en wat er de komende dagen op tafel komt.' : `Maak een menu voor ${data.planningPreferences.horizonDays} dagen met je eigen voorkeuren en voedingsdoelen.`}</p>
            <div className="p75-today-hero__actions">
              {meals.length ? <button type="button" className="p73-btn primary" onClick={() => navigate('planner', 'overview')}>Bekijk voedingsplan <ArrowRight size={17} aria-hidden="true" /></button> : <button type="button" className="p73-btn primary" onClick={planMeals}>Plan mijn maaltijden <ArrowRight size={17} aria-hidden="true" /></button>}
            </div>
          </>}
        </div>
        {leadDetails ? <PlannerImage recipe={leadDetails.recipe} priority className="p75-today-hero__image" /> : <PlannerImage kind="hero" priority className="p75-today-hero__image" />}
      </article>

      {upgrade ? (
        <details className="p75-today-update">
          <summary>Je app is bijgewerkt <ChevronDown size={16} aria-hidden="true" /></summary>
          <ul>{upgrade.changes.map((change) => <li key={change}>{change}</li>)}</ul>
          <div className="p73-row">
            {upgrade.pendingTargets ? <button type="button" className="p73-btn primary" onClick={() => controller.apply(acceptSuggestedTargets(today))}>Gebruik nieuwe doelen ({nlNumber(upgrade.pendingTargets.kcal)} kcal · {upgrade.pendingTargets.protein} g eiwit)</button> : null}
            <button type="button" className="p73-btn secondary" onClick={() => controller.apply(dismissUpgradeNotice())}>{upgrade.pendingTargets ? 'Mijn eigen doelen houden' : 'Begrepen'}</button>
          </div>
        </details>
      ) : null}
      {planner.message ? <Notice tone={planner.message.tone} title={planner.message.text} /> : null}

      <div className="p75-today__layout">
        <section className="p75-daily-menu" aria-labelledby="p75-daily-menu-title">
          <header className="p75-today__section-title">
            <h2 id="p75-daily-menu-title">Menu van vandaag</h2>
            <button type="button" className="p73-btn ghost" onClick={() => navigate('planner', 'overview')}>Bekijk week <ArrowRight size={16} aria-hidden="true" /></button>
          </header>
          {meals.length ? <div className="p75-daily-menu__list">{meals.map((meal) => <MealRow key={meal.id} meal={meal} controller={controller} onOpen={() => setOpenMealId(meal.id)} />)}</div> : <p className="p75-today__muted">Er staan vandaag geen maaltijden ingepland.{nextDate ? ` Je volgende menu begint ${dayLabel(nextDate, today).toLowerCase()} ${shortDate(nextDate)}.` : ''}</p>}
          <details className="p75-today-nutrition">
            <summary>Voeding vandaag <ChevronDown size={16} aria-hidden="true" /></summary>
            <dl>
              <div><dt>Gepland</dt><dd>{nlNumber(planned.kcal)} kcal · {nlNumber(planned.protein)} g eiwit</dd></div>
              <div><dt>Gegeten</dt><dd>{nlNumber(actual.calories)} kcal · {nlNumber(actual.protein)} g eiwit</dd></div>
              <div><dt>Dagdoel</dt><dd>{nlNumber(data.profile.calorieTarget)} kcal · {nlNumber(data.profile.proteinTarget)} g eiwit</dd></div>
            </dl>
          </details>
        </section>

        <div className="p75-today__rail">
          <section className="p75-today-shop" aria-labelledby="p75-today-shop-title">
            <ShoppingBasket size={20} aria-hidden="true" />
            <h2 id="p75-today-shop-title">Boodschappen</h2>
            {shoppingSummary?.order?.status === 'confirmed' ? <p>Bestelling bevestigd door Picnic.</p>
              : shoppingSummary?.order?.status === 'handoff' ? <p>Je mandje staat klaar. Rond je bestelling af in Picnic.</p>
              : shoppingSummary ? <p>{euro(shoppingSummary.totalCents)} voor de verpakkingen{shoppingSummary.source === 'demo' ? ' tegen demoprijzen' : ''}.</p>
              : <p>{future.length ? 'Zet je ingrediënten op een boodschappenlijst.' : 'Na het plannen kun je je boodschappen voorbereiden.'}</p>}
            {shopping.status?.connection?.status === 'expired' ? <button type="button" className="p73-btn ghost" onClick={() => navigate('settings', 'picnic')}>Koppel Picnic opnieuw <ArrowRight size={16} aria-hidden="true" /></button> : null}
            <button type="button" className="p73-btn ghost" onClick={() => navigate('shopping', !shoppingSummary && future.length ? 'prepare' : undefined)}>
              {!shoppingSummary && future.length ? 'Bereid boodschappen voor' : 'Bekijk boodschappen'} <ArrowRight size={16} aria-hidden="true" />
            </button>
          </section>

          {questions > 0 ? <button type="button" className="p75-today__task" onClick={() => navigate('planner', 'stock')}><span><strong>Voorraad controleren</strong><small>{questions} {questions === 1 ? 'open vraag' : 'open vragen'}</small></span><ArrowRight size={17} aria-hidden="true" /></button> : null}

          <section className="p75-today-progress" aria-labelledby="p75-today-progress-title">
            <header><h2 id="p75-today-progress-title">Je voortgang</h2><button type="button" className="p73-btn ghost small" aria-label="Bekijk voortgang" onClick={() => navigate('progress', 'overview')}><ArrowRight size={18} aria-hidden="true" /></button></header>
            <p>{progress.currentKg != null ? <><strong>{kg(progress.currentKg)}</strong> trendgewicht</> : 'Leg je eerste weging vast.'}</p>
            <details>
              <summary><Scale size={17} aria-hidden="true" />Gewicht vastleggen <ChevronDown size={15} aria-hidden="true" /></summary>
              <QuickWeight controller={controller} compact />
            </details>
          </section>

          {trainingToday && training ? <section className="p75-today-progress" aria-labelledby="p75-today-training-title">
            <header><h2 id="p75-today-training-title">Training vandaag</h2><Dumbbell size={18} aria-hidden="true" /></header>
            <p>{trainingToday.name} · {trainingToday.duration}</p>
            <button type="button" className="p73-btn secondary" onClick={() => onStartWorkout(training.selectedSessionTemplateId, today)}>Start training</button>
          </section> : null}
        </div>
      </div>
      {openMeal && openDetails ? <RecipeDetails key={`${openMeal.id}:${openDetails.recipe.id}`} recipe={openDetails.recipe} meal={openMeal} controller={controller} onClose={() => setOpenMealId(null)} /> : null}
    </section>
  );
}
