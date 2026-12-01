import { useMemo, useState } from 'react';
import { ArrowUpRight, BookOpen, CalendarClock, Check, ChefHat, ChevronLeft, ChevronRight, Clock3, Heart, MoreHorizontal, Package, RefreshCw, Shuffle, Snowflake, Truck } from 'lucide-react';
import type { AppController } from '../../state/useAppData';
import type { ShoppingController } from '../../state/useShopping';
import type { FoodPlannerController } from '../../state/useFoodPlanner';
import { allIngredients, getIngredient } from '../../data/project73/ingredients';
import { BASIC_PRODUCT_IDS, SPECIAL_SPICE_IDS, STANDARD_SPICE_IDS } from '../../data/foodPlanner/catalog';
import { answerQuestion, answerQuestions, completeSpiceSetup, CUISINE_LABELS, freezeMealPortions, freezerAction, replacePlannerMeal, setStock, setStockMany, submitFeedback, toggleInList, updatePlannerSettings } from '../../lib/foodPlanner/actions';
import { budgetMessage } from '../../lib/foodPlanner/budget';
import { currentCycle, plannerState } from '../../lib/foodPlanner/cycle';
import { formatSlot, isEveningSlot } from '../../lib/foodPlanner/delivery';
import { freezerChecks } from '../../lib/foodPlanner/freezer';
import { estimateStatus } from '../../lib/foodPlanner/inventory';
import { amsterdamDate, decideRun, nextCycleStart } from '../../lib/foodPlanner/schedule';
import { api, friendlyError } from '../../lib/project73/api';
import { dayLabel, euro, nlNumber, shortDate } from '../../lib/project73/format';
import { SLOT_LABELS } from '../../lib/project73/mealPlanner';
import { replacePlannedMeal, toggleFavoriteRecipe } from '../../lib/project73/actions';
import { activePlan, allRecipes, mealDetails, mealsOn } from '../../lib/project73/selectors';
import { addDays } from '../../lib/project73/weightTrend';
import { INVENTORY_STATUS_LABELS, type CycleFeedback, type InventoryLocation, type PlanningCycle } from '../../types/foodPlanner';
import type { PlannedMeal, Recipe } from '../../types/project73';
import type { DeliverySlotView } from '../../types/shopping';
import { Notice, SignInLink, Spinner, Stat } from './ui';
import { ResearchPanel } from './ResearchPanel';
import { CulinaryPanel } from './CulinaryPanel';
import { EatenControls } from './MealRow';
import { PlannerImage } from './PlannerImage';
import { RecipeDetails } from './RecipeDetails';
import { FoodPreferences } from './FoodPreferences';
import { PlannerFavorites, PlannerHistory } from './PlannerHistory';
import './foodPlannerVisual.css';

const TABS = [
  { id: 'overview', label: 'Overzicht' },
  { id: 'stock', label: 'Voorraad' },
  { id: 'freezer', label: 'Diepvries' },
  { id: 'history', label: 'Geschiedenis' },
  { id: 'favorites', label: 'Favorieten' },
  { id: 'knowledge', label: 'Ontdekkingen' },
  { id: 'taste', label: 'Smaakvoorkeuren' },
  { id: 'settings', label: 'Instellingen' },
] as const;

const STATUS_LABELS: Record<PlanningCycle['status'], { label: string; tone: 'good' | 'warn' | 'bad' | 'info' }> = {
  planned: { label: 'Gepland', tone: 'info' },
  cart_ready: { label: 'Mandje klaar', tone: 'good' },
  cart_partial: { label: 'Mandje deels klaar', tone: 'warn' },
  needs_attention: { label: 'Actie nodig', tone: 'warn' },
  ordered: { label: 'Besteld', tone: 'good' },
  completed: { label: 'Afgerond', tone: 'good' },
};

const LOCATION_LABELS: Record<InventoryLocation, string> = { koelkast: 'Koelkast', vriezer: 'Vriezer', kast: 'Voorraadkast', kruiden: 'Kruiden en basis', dranken: 'Dranken', huishouden: 'Huishouden' };

function ingredientName(id: string) {
  return getIngredient(id)?.name ?? id;
}

// ── Overview ────────────────────────────────────────────────────────────────

function DeliveryCard({ cycle, controller, planner, shopping }: { cycle: PlanningCycle; controller: AppController; planner: FoodPlannerController; shopping: ShoppingController }) {
  const [slots, setSlots] = useState<DeliverySlotView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const settings = plannerState(controller.data).settings;
  const proposal = cycle.delivery;
  const loadSlots = async () => {
    setLoading(true);
    setError(null);
    try { setSlots((await api.slots(shopping.isDemo)).slots.filter((slot) => slot.isAvailable)); } catch (cause) { setError(friendlyError(cause)); } finally { setLoading(false); }
  };
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Bezorging</p><h2>{proposal ? formatSlot(proposal) : 'Nog geen tijdvak'}</h2><p>{cycle.deliveryNote ?? 'Avondbezorging heeft de voorkeur. Jij keurt het tijdvak goed.'}</p></div><Truck size={20} color="var(--muted)" /></div>
      {proposal ? <div className="p73-row" style={{ marginBottom: 10 }}>
        <span className={`pill ${proposal.approved ? 'good' : 'warn'}`}>{proposal.approved ? 'Goedgekeurd' : 'Wacht op jouw akkoord'}</span>
        <span className="pill">{proposal.isEvening ? 'Avond' : 'Overdag'}</span>
        <span className="pill">Menu vanaf {shortDate(proposal.usableFrom)}</span>
      </div> : null}
      <div className="p73-row">
        {proposal && !proposal.approved ? <button type="button" className="p73-btn primary" disabled={planner.busy != null} onClick={() => void planner.approveDelivery(cycle.id, proposal.slotId)}>{planner.busy === 'delivery' ? <Spinner /> : <Check size={16} />}Keur dit tijdvak goed</button> : null}
        <button type="button" className="p73-btn ghost" onClick={() => void loadSlots()} disabled={loading}>{loading ? <Spinner /> : <CalendarClock size={16} />}Andere tijdvakken</button>
      </div>
      {error ? <div style={{ marginTop: 10 }}><Notice tone="bad" title={error} /></div> : null}
      {slots ? <div className="p73-stack" style={{ marginTop: 12, gap: 6 }}>
        {slots.length ? slots.slice(0, 12).map((slot) => {
          const evening = isEveningSlot(slot, settings.eveningStartHour);
          return <div key={slot.slotId} className="p73-row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-soft)' }}>
            <span>{formatSlot(slot)} {evening ? <span className="pill good">Avond</span> : <span className="pill">Overdag</span>}</span>
            <button type="button" className="p73-btn ghost small" disabled={planner.busy != null} onClick={() => { if (evening || window.confirm('Dit is een tijdvak overdag. Weet je het zeker?')) void planner.approveDelivery(cycle.id, slot.slotId); }}>Kies dit</button>
          </div>;
        }) : <p className="muted small">Geen beschikbare tijdvakken.</p>}
      </div> : null}
    </article>
  );
}

function BudgetCard({ cycle }: { cycle: PlanningCycle }) {
  const budget = cycle.budget;
  if (!budget) return null;
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Budget deze cyclus{budget.source === 'demo' ? ' · demoprijzen' : ''}</p><h2>{euro(budget.foodAndDrinksCents)} <small className="muted">van {euro(budget.budgetCents)}</small></h2><p>{budgetMessage(budget)}</p></div></div>
      {budget.overBudgetCents > 0 ? <Notice tone="warn" title={`${euro(budget.overBudgetCents)} boven budget`}>Vervang een duur gerecht of kies goedkopere producten in Boodschappen.</Notice> : null}
      <div className="stat-row" style={{ marginTop: 12 }}>
        <Stat label="Eten" value={euro(budget.foodCents)} />
        <Stat label="Dranken" value={euro(budget.drinksCents)} />
        <Stat label="Huishouden (apart)" value={euro(budget.householdCents)} />
        <Stat label="Bezorgkosten" value={budget.deliveryFeeCents == null ? 'Onbekend' : euro(budget.deliveryFeeCents)} hint={budget.deliveryFeeCents == null ? 'zie Picnic-app' : undefined} />
        <Stat label="Totaal" value={euro(budget.totalCents)} hint={budget.depositCents ? `incl. ${euro(budget.depositCents)} statiegeld` : undefined} />
      </div>
    </article>
  );
}

type BulkAction = { label: string; run: (ids: string[]) => void };

/** "Selecteer alles" + buttons that act on every ticked row at once. */
function BulkBar({ ids, selected, setSelected, actions }: { ids: string[]; selected: string[]; setSelected: (next: string[]) => void; actions: BulkAction[] }) {
  const picked = selected.filter((id) => ids.includes(id));
  const all = ids.length > 0 && picked.length === ids.length;
  return (
    <div className="p73-row between" style={{ flexWrap: 'wrap', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--line-soft)', marginBottom: 6 }}>
      <label className="p73-row" style={{ gap: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={all} onChange={() => setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])])} aria-label="Selecteer alles" />
        <span>{picked.length ? `${picked.length} geselecteerd` : 'Selecteer alles'}</span>
      </label>
      <div className="p73-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {actions.map((action) => <button key={action.label} type="button" className="p73-btn secondary small" disabled={!picked.length} onClick={() => { action.run(picked); setSelected(selected.filter((id) => !picked.includes(id))); }}>{action.label}{picked.length ? ` (${picked.length})` : ''}</button>)}
      </div>
    </div>
  );
}

function RowCheck({ id, label, selected, setSelected }: { id: string; label: string; selected: string[]; setSelected: (next: string[]) => void }) {
  return <input type="checkbox" checked={selected.includes(id)} onChange={() => setSelected(toggleInList(selected, id))} aria-label={`Selecteer ${label}`} style={{ marginTop: 3, flex: 'none' }} />;
}

function QuestionsCard({ controller }: { controller: AppController }) {
  const [selected, setSelected] = useState<string[]>([]);
  const state = plannerState(controller.data);
  // Until the one-time spice set-up is done, that card covers the standard spices and basics.
  const setupIds = new Set<string>([...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS]);
  const open = state.questions.filter((question) => !question.answer && (state.staplesSetupDone || !setupIds.has(question.itemId)));
  if (!open.length) return null;
  const ids = open.map((question) => question.id);
  const bulk = (answer: 'yes' | 'low' | 'no') => (picked: string[]) => controller.apply(answerQuestions(picked, answer));
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Even checken</p><h2>Heb je dit nog?</h2><p>Onbeantwoorde basisproducten staan al in je mandje (veilige keuze). Zeg “Ja” en het gaat eruit bij de volgende update. Vink meerdere aan om ze in één keer te beantwoorden.</p></div></div>
      <BulkBar ids={ids} selected={selected} setSelected={setSelected} actions={[{ label: 'Ja, heb ik', run: bulk('yes') }, { label: 'Bijna op', run: bulk('low') }, { label: 'Nee, op', run: bulk('no') }]} />
      <div className="p73-stack" style={{ gap: 8 }}>
        {open.map((question) => <div key={question.id} className="p73-row between" style={{ borderBottom: '1px solid var(--line-soft)', paddingBottom: 8, alignItems: 'flex-start' }}>
          <label className="p73-row" style={{ gap: 8, alignItems: 'flex-start', flex: 1, minWidth: 0, cursor: 'pointer' }}>
            <RowCheck id={question.id} label={question.text} selected={selected} setSelected={setSelected} />
            <span><strong>{question.text}</strong><br /><small className="muted">{question.reason}</small></span>
          </label>
          <div className="p73-row" style={{ gap: 6 }}>
            <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(answerQuestion(question.id, 'yes'))}>Ja</button>
            <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(answerQuestion(question.id, 'low'))}>Bijna op</button>
            <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(answerQuestion(question.id, 'no'))}>Nee</button>
          </div>
        </div>)}
      </div>
    </article>
  );
}

function SpiceSetupCard({ controller }: { controller: AppController }) {
  const [missing, setMissing] = useState<string[]>([]);
  const state = plannerState(controller.data);
  if (state.staplesSetupDone) return null;
  const ids = [...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS];
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Eenmalig</p><h2>Kruiden en basis</h2><p>Heb je de meeste standaardkruiden en basisproducten in huis? Tik aan wat je níet hebt.</p></div></div>
      <div className="chip-set" style={{ marginBottom: 12 }}>{ids.map((id) => <button key={id} type="button" className={`chip-toggle${missing.includes(id) ? ' on' : ''}`} aria-pressed={missing.includes(id)} onClick={() => setMissing(toggleInList(missing, id))}>{missing.includes(id) ? '✕ ' : ''}{ingredientName(id)}</button>)}</div>
      <button type="button" className="p73-btn primary" onClick={() => controller.apply(completeSpiceSetup(missing))}><Check size={16} />Ik heb de meeste standaardkruiden{missing.length ? ` (behalve ${missing.length})` : ''}</button>
      <p className="muted small" style={{ marginTop: 8 }}>Speciale kruiden ({SPECIAL_SPICE_IDS.map(ingredientName).join(', ')}) vraagt de app alleen als een recept ze nodig heeft.</p>
    </article>
  );
}

function VisualMealCard({ meal, recipe, controller, onOpen, featured = false }: { meal: PlannedMeal; recipe: Recipe; controller: AppController; onOpen: () => void; featured?: boolean }) {
  const details = mealDetails(controller.data, meal);
  const favorite = controller.data.favoriteRecipeIds.includes(recipe.id);
  const editable = meal.status === 'planned' && !meal.locked && !meal.leftoverOfMealId && !meal.fromFreezerId;
  const today = amsterdamDate();
  const isCycleMeal = plannerState(controller.data).cycles.some((cycle) => controller.data.mealPlans.some((plan) => plan.id === cycle.mealPlanId && plan.meals.some((item) => item.id === meal.id)));
  return (
    <article className={`p75-menu-dish ${featured ? 'p75-menu-dish--featured' : 'p75-menu-dish--row'}${meal.status === 'eaten' ? ' is-eaten' : ''}`}>
      <button type="button" className="p75-menu-dish__photo" onClick={onOpen} aria-label={`Bekijk recept: ${recipe.name}`}><PlannerImage recipe={{ ...recipe, slots: [meal.slot] }} label={recipe.name} priority={featured} /></button>
      <div className="p75-menu-dish__body"><div className="p75-menu-dish__heading"><p className="p75-section-label">{SLOT_LABELS[meal.slot]}{featured && recipe.cuisine ? ` · ${CUISINE_LABELS[recipe.cuisine]}` : ''}</p><button type="button" className={`p75-menu-favorite${favorite ? ' is-favorite' : ''}`} aria-label={favorite ? `Verwijder ${recipe.name} uit favorieten` : `Bewaar ${recipe.name} als favoriet`} aria-pressed={favorite} onClick={() => controller.apply(toggleFavoriteRecipe(recipe.id))}><Heart size={19} fill={favorite ? 'currentColor' : 'none'} /></button></div>
        <button type="button" className="fp-recipe-title-button" onClick={onOpen}><h3>{recipe.name}</h3></button>
        <div className="p75-menu-dish__meta"><span><Clock3 size={15} aria-hidden="true" />{meal.fromFreezerId ? 'Doorwarmen' : `${recipe.totalMinutes} min`}</span>{details ? <><span>{nlNumber(details.nutrition.totals.kcal)} kcal</span><span>{nlNumber(details.nutrition.totals.protein)} g eiwit</span></> : null}</div>
        {meal.leftoverOfMealId || meal.fromFreezerId || recipe.treat || meal.extraUse === 'freeze' ? <p className="p75-menu-dish__note">{[meal.leftoverOfMealId && 'Een restje van eerder', meal.fromFreezerId && 'Uit je vriezer', recipe.treat && 'Ruimte voor iets lekkers', meal.extraUse === 'freeze' && `${meal.extraServings} extra portie om in te vriezen`].filter(Boolean).join(' · ')}</p> : null}
        <div className="p75-menu-dish__actions"><button type="button" className={featured ? 'p73-btn primary' : 'fp-view-recipe'} onClick={onOpen}>{featured ? 'Bekijk het recept' : 'Bereiding'}<ArrowUpRight size={17} aria-hidden="true" /></button>{editable ? <button type="button" className="fp-swap-recipe" onClick={() => controller.apply(isCycleMeal ? replacePlannerMeal(meal.id) : replacePlannedMeal(meal.id, today))} aria-label={`Vervang gerecht: ${recipe.name}`}><Shuffle size={16} aria-hidden="true" />Ander gerecht</button> : null}</div>
        <div className="p75-menu-dish__record"><EatenControls meal={meal} controller={controller} compact />{meal.extraUse === 'freeze' && meal.date <= today ? <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(freezeMealPortions(meal.id, meal.extraServings ?? 1))}><Snowflake size={14} />Ingevroren</button> : null}</div>
      </div>
    </article>
  );
}

function monday(date: string) { const weekday = new Date(`${date}T12:00Z`).getUTCDay(); return addDays(date, -((weekday + 6) % 7)); }
const weekdayLabel = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', timeZone: 'UTC' });

function MenuCard({ cycle, controller, planner, onOpenMealPlan }: { cycle: PlanningCycle | null; controller: AppController; planner: FoodPlannerController; onOpenMealPlan?: () => void }) {
  const { data } = controller;
  const plan = activePlan(data) ?? data.mealPlans.find((item) => item.id === cycle?.mealPlanId) ?? [...data.mealPlans].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const recipes = useMemo(() => new Map(allRecipes(data).map((recipe) => [recipe.id, recipe])), [data]);
  const today = amsterdamDate();
  const [chosenDate, setChosenDate] = useState<string>('');
  const [week, setWeek] = useState(0);
  const [openMealId, setOpenMealId] = useState<string | null>(null);
  if (!plan) return null;
  const dates = [...new Set(data.mealPlans.flatMap((item) => item.meals.map((meal) => meal.date)))].sort();
  const firstDate = dates.find((date) => date >= today) ?? dates.at(-1) ?? today;
  const baseWeek = monday(firstDate);
  const weekDates = Array.from({ length: 7 }, (_, index) => addDays(baseWeek, week * 7 + index));
  const savedPlans = [...data.mealPlans].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.createdAt.localeCompare(a.createdAt));
  const savedDates = new Set(savedPlans.flatMap((item) => item.meals.map((meal) => meal.date)));
  const activeDate = chosenDate && weekDates.includes(chosenDate) ? chosenDate : weekDates.find((date) => date >= today && savedDates.has(date)) ?? weekDates[0];
  const meals = mealsOn(data, activeDate);
  const selectedPlan = savedPlans.find((item) => item.meals.some((meal) => meal.id === meals[0]?.id));
  const selectedCycle = plannerState(data).cycles.find((item) => item.mealPlanId === selectedPlan?.id);
  const featuredMeal = meals.find((meal) => meal.slot === 'dinner' && meal.status === 'planned') ?? meals.find((meal) => meal.slot !== 'snack' && meal.status === 'planned') ?? meals.find((meal) => meal.slot === 'dinner') ?? meals[0];
  const featuredRecipe = featuredMeal ? recipes.get(featuredMeal.recipeId) : null;
  const openMeal = savedPlans.flatMap((item) => item.meals).find((meal) => meal.id === openMealId);
  const openRecipe = openMeal ? recipes.get(openMeal.recipeId) : null;
  const replaced = Boolean(selectedCycle?.cartStaleAt && selectedCycle.cartStaleAt > (selectedCycle.cartSyncedAt ?? ''));
  return (
    <section className="fp-menu-section" id="fp-menu" aria-labelledby="fp-menu-heading">
      <div className="fp-section-head">
        <div><h2 id="fp-menu-heading">{shortDate(weekDates[0])} — {shortDate(weekDates[6])}</h2><p className="fp-section-intro">{weekDates.filter((date) => savedDates.has(date)).length} dagen met een opgeslagen menu.</p></div>
        <div className="p75-week-controls"><button type="button" aria-label="Vorige week" onClick={() => { setWeek((current) => current - 1); setChosenDate(''); }}><ChevronLeft size={20} /></button><button type="button" aria-label="Volgende week" onClick={() => { setWeek((current) => current + 1); setChosenDate(''); }}><ChevronRight size={20} /></button></div>
      </div>
      {replaced && selectedCycle ? <div style={{ marginBottom: 12 }}><Notice tone="info" title="Menu gewijzigd">Werk het mandje bij zodat de boodschappen kloppen. <button type="button" className="p73-btn ghost small" disabled={planner.busy != null} onClick={() => void planner.updateCart(selectedCycle.id)}>{planner.busy === 'cart' ? <Spinner /> : <RefreshCw size={14} />}Werk mandje bij</button></Notice></div> : null}
      <div className="p75-week-strip" role="group" aria-label="Kies je menudag">{weekDates.map((date) => <button key={date} type="button" aria-label={`${dayLabel(date, today)}, ${shortDate(date)}${savedDates.has(date) ? ', menu beschikbaar' : ', nog geen opgeslagen menu'}`} aria-pressed={activeDate === date} className={`${activeDate === date ? 'is-selected' : ''}${date === today ? ' is-today' : ''}`} onClick={() => setChosenDate(date)}><span>{date === today ? 'Vandaag' : weekdayLabel.format(new Date(`${date}T12:00Z`)).replace('.', '')}</span><strong>{Number(date.slice(-2))}</strong><i className={savedDates.has(date) ? 'has-menu' : ''} aria-hidden="true" /></button>)}</div>
      <div className="p75-selected-day"><h3>{dayLabel(activeDate, today)}</h3><span>{shortDate(activeDate)}</span></div>
      {featuredMeal && featuredRecipe ? <div className="p75-day-menu"><VisualMealCard meal={featuredMeal} recipe={featuredRecipe} controller={controller} onOpen={() => setOpenMealId(featuredMeal.id)} featured />{meals.length > 1 ? <div className="p75-menu-chronology"><h4>Ook op je menu</h4>{meals.filter((meal) => meal.id !== featuredMeal.id).map((meal) => { const recipe = recipes.get(meal.recipeId); return recipe ? <VisualMealCard key={meal.id} meal={meal} recipe={recipe} controller={controller} onOpen={() => setOpenMealId(meal.id)} /> : null; })}</div> : null}</div> : <div className="p75-menu-empty"><p className="p75-section-label">Een open plek in je week</p><h3>Voor deze dag staat nog niets gepland.</h3><p>Hier verschijnen je maaltijden zodra er een menu voor deze dag is opgeslagen.</p><button type="button" className="p73-btn secondary" onClick={() => { setWeek(0); setChosenDate(firstDate); }}>Terug naar je menu<ArrowUpRight size={17} /></button></div>}
      {selectedCycle && (selectedCycle.drinks.length || selectedCycle.household.length) ? <div className="fp-menu-extras"><Package size={18} aria-hidden="true" /><div>{selectedCycle.drinks.length ? <p><strong>Ook meegenomen</strong> {selectedCycle.drinks.map(ingredientName).join(' · ')}</p> : null}{selectedCycle.household.length ? <p><strong>Voor thuis</strong> {selectedCycle.household.map(ingredientName).join(' · ')}</p> : null}</div></div> : null}
      {onOpenMealPlan ? <div className="p75-manual-entry"><div><strong>Liever zelf schuiven?</strong><p>Pas porties aan, zet een maaltijd vast of kies zelf een recept.</p></div><button type="button" className="p73-btn ghost" onClick={onOpenMealPlan}>Zelf je plan aanpassen<ArrowUpRight size={17} /></button></div> : null}
      {openRecipe && openMeal ? <RecipeDetails key={`${openMeal.id}_${openRecipe.id}`} recipe={openRecipe} meal={openMeal} controller={controller} onClose={() => setOpenMealId(null)} /> : null}
    </section>
  );
}

function FeedbackCard({ cycle, controller }: { cycle: PlanningCycle; controller: AppController }) {
  const { data } = controller;
  const plan = data.mealPlans.find((item) => item.id === cycle.mealPlanId);
  const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
  const dishes = [...new Set((plan?.meals ?? []).filter((meal) => (meal.slot === 'dinner' || meal.slot === 'lunch') && !meal.leftoverOfMealId).map((meal) => meal.recipeId))];
  const [portions, setPortions] = useState<CycleFeedback['portions']>();
  const [liked, setLiked] = useState<string[]>([]);
  const [again, setAgain] = useState<string[]>([]);
  const [notAgain, setNotAgain] = useState<string[]>([]);
  const [leftovers, setLeftovers] = useState<string[]>([]);
  const [outOfStock, setOutOfStock] = useState<string[]>([]);
  const stockCandidates = [...cycle.drinks, ...cycle.staples, 'eieren', 'halfvolle_melk', 'olijfolie'].filter((id, index, list) => list.indexOf(id) === index && getIngredient(id));
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">30 seconden</p><h2>Hoe was het menu?</h2><p>Eén keer “niet meer” blokkeert alleen dat gerecht. Vervangen of overslaan telt maar licht mee.</p></div><BookOpen size={20} color="var(--muted)" /></div>
      <div className="segmented" role="radiogroup" aria-label="Porties">
        {([['too_little', 'Te weinig'], ['enough', 'Genoeg'], ['too_much', 'Te veel']] as const).map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={portions === value} className={portions === value ? 'active' : ''} onClick={() => setPortions(value)}>{label}</button>)}
      </div>
      <div className="p73-stack" style={{ gap: 8, marginTop: 12 }}>
        {dishes.map((id) => <div key={id} className="p73-row between" style={{ borderBottom: '1px solid var(--line-soft)', paddingBottom: 6 }}>
          <span>{recipes.get(id)?.name ?? id}</span>
          <div className="chip-set">
            <button type="button" className={`chip-toggle${liked.includes(id) ? ' on' : ''}`} onClick={() => setLiked(toggleInList(liked, id))}>Lekker</button>
            <button type="button" className={`chip-toggle${again.includes(id) ? ' on' : ''}`} onClick={() => { setAgain(toggleInList(again, id)); setNotAgain(notAgain.filter((item) => item !== id)); }}>Nog eens</button>
            <button type="button" className={`chip-toggle${notAgain.includes(id) ? ' on' : ''}`} onClick={() => { setNotAgain(toggleInList(notAgain, id)); setAgain(again.filter((item) => item !== id)); }}>Niet meer</button>
            <button type="button" className={`chip-toggle${leftovers.includes(id) ? ' on' : ''}`} onClick={() => setLeftovers(toggleInList(leftovers, id))}>Restje over</button>
          </div>
        </div>)}
      </div>
      <p className="muted small" style={{ margin: '12px 0 6px' }}>Wat is op?</p>
      <div className="chip-set">{stockCandidates.map((id) => <button key={id} type="button" className={`chip-toggle${outOfStock.includes(id) ? ' on' : ''}`} onClick={() => setOutOfStock(toggleInList(outOfStock, id))}>{ingredientName(id)}</button>)}</div>
      <button type="button" className="p73-btn primary" style={{ marginTop: 12 }} onClick={() => controller.apply(submitFeedback({ cycleStart: cycle.id, portions, liked, again, notAgain, leftovers, outOfStock }))}><Check size={16} />Verstuur</button>
    </article>
  );
}

function PlannerHero({ controller, cycle, planner }: { controller: AppController; cycle: PlanningCycle | null; planner: FoodPlannerController }) {
  const state = plannerState(controller.data);
  const today = amsterdamDate();
  const running = planner.busy === 'research' || planner.researchStatus?.runInProgress;
  const plan = activePlan(controller.data);
  const manualMenu = plan && plan.id !== cycle?.mealPlanId;
  const weeklyBudget = controller.data.planningPreferences.weeklyGroceryBudgetEur;
  return (
    <div className="p75-plan-context"><span>{running ? <><Spinner size={14} />Een nieuw menu wordt voorbereid.</> : <><CalendarClock size={16} aria-hidden="true" />{manualMenu ? 'Jouw opgeslagen menu' : cycle ? `Je menu vanaf ${shortDate(cycle.mealWindowStart)}` : controller.data.mealPlans.some((item) => item.meals.length) ? 'Jouw opgeslagen menu' : `Volgende plandag: ${shortDate(state.settings.firstCycleDate > today ? state.settings.firstCycleDate : nextCycleStart(today, state.settings))}`}</>}</span>{manualMenu ? weeklyBudget != null ? <span>Weekbudget {euro(weeklyBudget * 100)}</span> : null : <span>{euro(state.settings.foodBudgetCents)} voor eten en drinken <small>/ {state.settings.cycleLengthDays} dagen</small></span>}</div>
  );
}

function Overview({ controller, planner, shopping, onOpenMealPlan }: { controller: AppController; planner: FoodPlannerController; shopping: ShoppingController; onOpenMealPlan?: () => void }) {
  const state = plannerState(controller.data);
  const today = amsterdamDate();
  const cycle = currentCycle(state, today);
  const hasStoredPlan = controller.data.mealPlans.some((item) => item.meals.length > 0);
  const decision = decideRun(new Date(), state.settings, state.cycles, 'manual');
  const previous = [...state.cycles].filter((item) => item.endDate < today && !item.feedbackId).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const status = cycle ? STATUS_LABELS[cycle.status] : null;
  return (
    <div className="fp-overview">
      <PlannerHero controller={controller} cycle={cycle} planner={planner} />
      {cycle || hasStoredPlan ? <MenuCard key={cycle?.id ?? 'manual'} cycle={cycle} controller={controller} planner={planner} onOpenMealPlan={onOpenMealPlan} /> : null}
      <details className="p75-plan-logistics" open={!hasStoredPlan || cycle?.status === 'needs_attention' || cycle?.status === 'cart_partial'}><summary><span>{cycle ? 'Boodschappen en bezorging' : hasStoredPlan ? 'Automatisch plannen' : 'Je volgende menu'}</span>{status ? <span>{status.label}</span> : null}</summary><div className="fp-logistics-grid">
        {cycle ? <article className="p73-card">
          <div className="p73-card-head">
            <div><p className="p73-kicker">Cyclus {shortDate(cycle.startDate)} – {shortDate(cycle.endDate)}</p><h2>{status?.label}</h2><p>{cycle.cartNote ?? 'Mandje nog niet bijgewerkt.'}</p></div>
            {status ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
          </div>
          <div className="p73-row">
            <button type="button" className="p73-btn secondary" disabled={planner.busy != null} onClick={() => void planner.updateCart(cycle.id)}>{planner.busy === 'cart' ? <Spinner /> : <RefreshCw size={16} />}Werk mandje bij</button>
            {decision.run ? <button type="button" className="p73-btn primary" disabled={planner.busy != null} onClick={() => void planner.runNow()}>{planner.busy === 'run' ? <Spinner /> : <ChefHat size={16} />}Plan nieuwe cyclus</button> : null}
          </div>
          <p className="muted small" style={{ margin: '10px 0 0' }}>De app vult alleen het mandje. Bestellen en betalen doe je zelf, in de Picnic-app of na jouw akkoord in Boodschappen. Producten die je zelf toevoegde blijven staan.</p>
          {cycle.notes.length ? <details className="fp-cycle-notes"><summary>Goed om te weten ({cycle.notes.length})</summary><ul>{cycle.notes.map((note) => <li key={note}>{note}</li>)}</ul></details> : null}
        </article> : <article className="p73-card">
          <div className="empty-p73"><ChefHat size={30} /><h3>Nog geen cyclus gepland</h3><p>{decision.run ? 'De cyclus van vandaag kan nu gepland worden.' : `De volgende cyclus begint op ${shortDate(state.settings.firstCycleDate > today ? state.settings.firstCycleDate : nextCycleStart(today, state.settings))}.`}</p>
            <button type="button" className="p73-btn primary" disabled={planner.busy != null || !decision.run} onClick={() => void planner.runNow()}>{planner.busy === 'run' ? <Spinner /> : <ChefHat size={16} />}Plan nu</button>{onOpenMealPlan ? <button type="button" className="p73-btn ghost" onClick={onOpenMealPlan}>Of stel zelf je menu samen<ArrowUpRight size={16} /></button> : null}</div>
        </article>}
        {cycle ? <DeliveryCard cycle={cycle} controller={controller} planner={planner} shopping={shopping} /> : null}
        {cycle ? <BudgetCard cycle={cycle} /> : null}
      </div></details>
      <div className="fp-stock-prompts"><SpiceSetupCard controller={controller} /><QuestionsCard controller={controller} /></div>
      {previous ? <FeedbackCard key={previous.id} cycle={previous} controller={controller} /> : null}
      <details className="fp-chef-backstage"><summary><BookOpen size={20} aria-hidden="true" /><span><strong>Ontdekkingen achter je menu</strong><small>Je recepten, bronnen en onderzoek.</small></span></summary><div className="fp-chef-backstage__content"><ResearchPanel planner={planner} /><CulinaryPanel knowledge={planner.researchStatus?.culinary} compact /></div></details>
    </div>
  );
}

// ── Other tabs ──────────────────────────────────────────────────────────────

function StockTab({ controller }: { controller: AppController }) {
  const state = plannerState(controller.data);
  const today = amsterdamDate();
  const [adding, setAdding] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const bulk = (status: 'present' | 'low' | 'out') => (picked: string[]) => controller.apply(setStockMany(picked, status));
  const bulkActions: BulkAction[] = [{ label: 'Heb ik', run: bulk('present') }, { label: 'Bijna op', run: bulk('low') }, { label: 'Op', run: bulk('out') }];
  const groups = new Map<InventoryLocation, typeof state.inventory>();
  for (const item of state.inventory) groups.set(item.location, [...(groups.get(item.location) ?? []), item]);
  const addable = allIngredients.filter((item) => !state.inventory.some((entry) => entry.itemId === item.id)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="p73-stack" style={{ gap: 18 }}>
      <Notice tone="info" title="Voorraad is een schatting">Gekocht betekent niet dat het er nog is. De app schat op basis van aankoop, houdbaarheid en gebruik, en vraagt het kort als het ertoe doet.</Notice>
      <article className="p73-card">
        <div className="p73-row"><select value={adding} onChange={(event) => setAdding(event.target.value)} aria-label="Product toevoegen"><option value="">Product toevoegen…</option>{addable.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <button type="button" className="p73-btn secondary" disabled={!adding} onClick={() => { controller.apply(setStock(adding, 'present')); setAdding(''); }}>Heb ik</button></div>
      </article>
      {[...groups.entries()].map(([location, items]) => <article key={location} className="p73-card">
        <div className="p73-card-head"><div><h2>{LOCATION_LABELS[location]}</h2></div><Package size={20} color="var(--muted)" /></div>
        <BulkBar ids={items.map((item) => item.itemId)} selected={selected} setSelected={setSelected} actions={bulkActions} />
        {items.sort((a, b) => ingredientName(a.itemId).localeCompare(ingredientName(b.itemId))).map((item) => {
          const ingredient = getIngredient(item.itemId);
          const estimate = ingredient ? estimateStatus(item, ingredient, today) : null;
          const tone = estimate?.status === 'present' || estimate?.status === 'probably_present' ? 'good' : estimate?.status === 'unknown' ? '' : 'warn';
          return <div key={item.itemId} className="p73-row between" style={{ borderBottom: '1px solid var(--line-soft)', padding: '6px 0' }}>
            <label className="p73-row" style={{ gap: 8, flex: 1, minWidth: 0, cursor: 'pointer' }}>
              <RowCheck id={item.itemId} label={ingredientName(item.itemId)} selected={selected} setSelected={setSelected} />
              <PlannerImage kind="product" className="planner-ingredient-thumb" category={ingredient?.category} label={ingredientName(item.itemId)} />
              <span>{ingredientName(item.itemId)} <span className={`pill ${tone}`} title={estimate?.reason}>{estimate ? INVENTORY_STATUS_LABELS[estimate.status] : 'Onbekend'}</span></span>
            </label>
            <div className="p73-row" style={{ gap: 4 }}>
              <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(setStock(item.itemId, 'present'))}>Heb ik</button>
              <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(setStock(item.itemId, 'low'))}>Bijna op</button>
              <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(setStock(item.itemId, 'out'))}>Op</button>
            </div>
          </div>;
        })}
      </article>)}
      {!state.inventory.length ? <p className="muted">Nog geen voorraad bekend. Na je eerste bestelling vult deze lijst zich vanzelf.</p> : null}
    </div>
  );
}

function FreezerTab({ controller }: { controller: AppController }) {
  const state = plannerState(controller.data);
  const checks = freezerChecks(state.freezer, amsterdamDate());
  return (
    <div className="p73-stack" style={{ gap: 18 }}>
      <Notice tone="info" title="Veilig bewaren">Restjes in de koelkast: binnen 2 dagen opeten. Zelfgemaakte diepvriesmaaltijden plant de app binnen 60 dagen (vis 30 dagen) en vraagt na 45 dagen of de portie er nog is.</Notice>
      {checks.length ? checks.map(({ portion, needsConfirmation, expired, daysLeft }) => <article key={portion.id} className="p73-card">
        <div className="p73-card-head"><div className="p73-row" style={{ gap: 10 }}><PlannerImage kind="product" className="planner-ingredient-thumb" category="diepvries" label={portion.name} /><div><h2>{portion.name}</h2><p>{portion.portions} {portion.portions === 1 ? 'portie' : 'porties'} · ingevroren {shortDate(portion.frozenOn)} · {expired ? 'over de aanbevolen datum' : `nog ${daysLeft} dagen`}{portion.status === 'planned' ? ' · ingepland' : ''}</p></div></div></div>
        {expired ? <Notice tone="warn" title="Liever weggooien">Deze portie is ouder dan de veilige bewaartermijn.</Notice> : null}
        {needsConfirmation && !expired ? <Notice tone="info" title="Is deze portie er nog?" /> : null}
        <div className="p73-row" style={{ marginTop: 10 }}>
          <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(freezerAction(portion.id, 'eaten'))}>Gegeten</button>
          <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(freezerAction(portion.id, 'confirm'))}>Nog aanwezig</button>
          <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(freezerAction(portion.id, 'discarded'))}>Weggegooid</button>
        </div>
      </article>) : <p className="muted">De vriezer is leeg. Bij grote batches plant de app een extra portie om in te vriezen.</p>}
    </div>
  );
}

function TasteTab({ controller }: { controller: AppController }) { return <FoodPreferences controller={controller} />; }

function SettingsTab({ controller, planner }: { controller: AppController; planner: FoodPlannerController }) {
  const settings = plannerState(controller.data).settings;
  const set = (patch: Parameters<typeof updatePlannerSettings>[0]) => controller.apply(updatePlannerSettings(patch));
  const number = (value: string, fallback: number) => Number.isFinite(Number(value)) && value !== '' ? Number(value) : fallback;
  return (
    <div className="p73-stack" style={{ gap: 18 }}><article className="p73-card">
      <div className="p73-fields">
        <label className="p73-field">Budget eten + drinken per cyclus (€)<input inputMode="decimal" defaultValue={settings.foodBudgetCents / 100} onBlur={(event) => set({ foodBudgetCents: Math.round(Math.max(10, number(event.target.value.replace(',', '.'), 60)) * 100) })} /></label>
        <label className="p73-field">Eerste cyclus<input type="date" defaultValue={settings.firstCycleDate} onBlur={(event) => event.target.value && set({ firstCycleDate: event.target.value })} /></label>
        <label className="p73-field">Zelfde gerecht pas weer na (dagen)<input inputMode="numeric" defaultValue={settings.cooldownDays} onBlur={(event) => set({ cooldownDays: Math.min(60, Math.max(3, Math.round(number(event.target.value, 14)))) })} /></label>
        <label className="p73-field">Aandeel nieuwe gerechten (%)<input inputMode="numeric" defaultValue={Math.round(settings.noveltyTarget * 100)} onBlur={(event) => set({ noveltyTarget: Math.min(0.9, Math.max(0.1, number(event.target.value, 50) / 100)) })} /></label>
        <label className="p73-field">Snelle avondmaaltijden per cyclus (≤{settings.quickDinnerMaxMinutes} min)<input inputMode="numeric" defaultValue={settings.minQuickDinnersPerCycle} onBlur={(event) => set({ minQuickDinnersPerCycle: Math.min(3, Math.max(0, Math.round(number(event.target.value, 2)))) })} /></label>
        <label className="p73-field">Avond begint om (uur)<input inputMode="numeric" defaultValue={settings.eveningStartHour} onBlur={(event) => set({ eveningStartHour: Math.min(21, Math.max(15, Math.round(number(event.target.value, 17)))) })} /></label>
        <label className="p73-field">Startgewicht (kg)<input inputMode="decimal" defaultValue={settings.startWeightKg} onBlur={(event) => set({ startWeightKg: number(event.target.value.replace(',', '.'), 88) })} /></label>
        <label className="p73-field">Doelgewicht (kg)<input inputMode="decimal" defaultValue={settings.goalWeightKg} onBlur={(event) => set({ goalWeightKg: number(event.target.value.replace(',', '.'), 75) })} /></label>
      </div>
      <div style={{ marginTop: 14 }}>
        <label className="switch"><span>Automatisch plannen<p>{planner.researchStatus?.scheduler.verified ? 'Uitvoering wanneer de app gesloten is, is door de server bevestigd.' : 'Uitvoering wanneer de app gesloten is, is nog niet door de server bevestigd.'} Gemiste cycli worden niet ingehaald.</p></span><input type="checkbox" checked={settings.autoPlan} onChange={(event) => set({ autoPlan: event.target.checked })} /></label>
        <label className="switch"><span>Mandje automatisch vullen<p>Zonder akkoord op het menu. Bestellen en betalen nooit zonder jou.</p></span><input type="checkbox" checked={settings.autoCart} onChange={(event) => set({ autoCart: event.target.checked })} /></label>
        <label className="switch"><span>Online nieuwe recepten zoeken<p>Alleen met een ingestelde AI-provider; recepten krijgen altijd hun echte bron.</p></span><input type="checkbox" checked={settings.onlineRecipeSearch} onChange={(event) => set({ onlineRecipeSearch: event.target.checked })} /></label>
      </div>
      <p className="muted small" style={{ margin: '12px 0 0' }}>Tijdzone: Europe/Amsterdam. Huishoudproducten tellen niet mee voor het budget.</p>
    </article><ResearchPanel planner={planner} settingsOnly /></div>
  );
}

export function FoodPlannerPage({ controller, planner, shopping, tab, setTab, onOpenMealPlan }: { controller: AppController; planner: FoodPlannerController; shopping: ShoppingController; tab: string; setTab: (tab: string) => void; onOpenMealPlan?: () => void }) {
  const active = TABS.some((item) => item.id === tab) ? tab : 'overview';
  const signedOut = controller.syncStatus === 'auth_required' || controller.syncStatus === 'local_only';
  return (
    <section className="page p73 food-planner-visual">
      <header className="p73-title">
        <div><p className="p73-kicker">Eten met aandacht</p><h1>{active === 'overview' ? 'Jouw weekmenu.' : active === 'taste' ? 'Eten op jouw manier.' : TABS.find((item) => item.id === active)?.label}</h1></div>
      </header>
      <nav className="p75-planner-nav" aria-label="Onderdelen van je voedingsplan">{[{ id: 'overview', label: 'Weekmenu' }, { id: 'knowledge', label: 'Recepten' }, { id: 'favorites', label: 'Bewaard' }, { id: 'taste', label: 'Mijn smaak' }].map((item) => <button key={item.id} type="button" aria-current={active === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}>{item.label}</button>)}<details className="p75-planner-more"><summary className={!['overview', 'knowledge', 'favorites', 'taste'].includes(active) ? 'is-selected' : ''}><MoreHorizontal size={19} aria-hidden="true" />Meer</summary><div>{TABS.filter((item) => !['overview', 'knowledge', 'favorites', 'taste'].includes(item.id)).map((item) => <button key={item.id} type="button" aria-current={active === item.id ? 'page' : undefined} onClick={(event) => { setTab(item.id); event.currentTarget.closest('details')?.removeAttribute('open'); }}>{item.label}</button>)}</div></details></nav>
      {signedOut ? <Notice tone="warn" title="Niet ingelogd">Log in om automatisch te plannen, je voorraad te bewaren en je Picnic-mandje te laten vullen.<br /><SignInLink /></Notice> : null}
      {planner.message && !signedOut ? <Notice tone={planner.message.tone} title={planner.message.text} /> : null}
      {shopping.isDemo ? <p className="p75-planner-demo" role="note"><strong>Demo.</strong> Voorbeeldprijzen; koppel Picnic in Instellingen voor je eigen mandje.</p> : null}
      {active === 'overview' ? <Overview controller={controller} planner={planner} shopping={shopping} onOpenMealPlan={onOpenMealPlan} /> : null}
      {active === 'stock' ? <StockTab controller={controller} /> : null}
      {active === 'freezer' ? <FreezerTab controller={controller} /> : null}
      {active === 'history' ? <PlannerHistory controller={controller} /> : null}
      {active === 'favorites' ? <PlannerFavorites controller={controller} /> : null}
      {active === 'knowledge' ? <CulinaryPanel knowledge={planner.researchStatus?.culinary} /> : null}
      {active === 'taste' ? <TasteTab controller={controller} /> : null}
      {active === 'settings' ? <SettingsTab controller={controller} planner={planner} /> : null}
    </section>
  );
}
