import { useMemo, useState } from 'react';
import { CalendarClock, Check, ChefHat, Clock3, Heart, Package, RefreshCw, Shuffle, Snowflake, Sparkles, Truck, Utensils } from 'lucide-react';
import type { AppController } from '../../state/useAppData';
import type { ShoppingController } from '../../state/useShopping';
import type { FoodPlannerController } from '../../state/useFoodPlanner';
import { allIngredients, getIngredient } from '../../data/project73/ingredients';
import { BASIC_PRODUCT_IDS, SPECIAL_SPICE_IDS, STANDARD_SPICE_IDS } from '../../data/foodPlanner/catalog';
import { answerQuestion, answerQuestions, completeSpiceSetup, CUISINE_LABELS, freezeMealPortions, freezerAction, replacePlannerMeal, setStock, setStockMany, submitFeedback, toggleInList, updatePlannerSettings, updateTaste } from '../../lib/foodPlanner/actions';
import { budgetMessage } from '../../lib/foodPlanner/budget';
import { currentCycle, plannerState } from '../../lib/foodPlanner/cycle';
import { formatSlot, isEveningSlot } from '../../lib/foodPlanner/delivery';
import { freezerChecks } from '../../lib/foodPlanner/freezer';
import { estimateStatus } from '../../lib/foodPlanner/inventory';
import { amsterdamDate, decideRun, nextCycleStart } from '../../lib/foodPlanner/schedule';
import { api, friendlyError } from '../../lib/project73/api';
import { dayLabel, euro, nlNumber, shortDate } from '../../lib/project73/format';
import { SLOT_LABELS } from '../../lib/project73/mealPlanner';
import { toggleFavoriteRecipe } from '../../lib/project73/actions';
import { allRecipes, mealDetails } from '../../lib/project73/selectors';
import { INVENTORY_STATUS_LABELS, type CycleFeedback, type InventoryLocation, type PlanningCycle } from '../../types/foodPlanner';
import type { Cuisine, PlannedMeal, Recipe } from '../../types/project73';
import type { DeliverySlotView } from '../../types/shopping';
import { Notice, SignInLink, Spinner, Stat } from './ui';
import { ResearchPanel } from './ResearchPanel';
import { CulinaryPanel } from './CulinaryPanel';
import { EatenControls } from './MealRow';
import { PlannerImage } from './PlannerImage';
import { RecipeDetails } from './RecipeDetails';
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
const STYLE_OPTIONS: Array<[string, string]> = [['afhaal_stijl', 'Chinees afhaal'], ['noedels', 'Noedels'], ['veel_rijst', 'Veel rijst'], ['frituur', 'Gefrituurd'], ['zoet_ontbijt', 'Zoet ontbijt']];
const FAVORITE_OPTIONS = ['kipfilet', 'kippendij', 'zalmfilet', 'biefstuk', 'kabeljauw', 'garnalen', 'eieren', 'broccoli', 'bimi', 'spinazie', 'feta', 'halloumi', 'creme_fraiche_light', 'verse_peterselie', 'verse_koriander', 'verse_dille', 'verse_basilicum'];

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

function VisualMealCard({ meal, recipe, controller, onOpen, compact = false }: { meal: PlannedMeal; recipe: Recipe; controller: AppController; onOpen: () => void; compact?: boolean }) {
  const details = mealDetails(controller.data, meal);
  const favorite = controller.data.favoriteRecipeIds.includes(recipe.id);
  const editable = meal.status === 'planned' && !meal.leftoverOfMealId && !meal.fromFreezerId;
  const today = amsterdamDate();
  return (
    <article className={`fp-meal-card fp-meal-card--${meal.slot}${compact ? ' fp-meal-card--compact' : ''}${meal.status === 'eaten' ? ' fp-meal-card--eaten' : ''}`}>
      <div className="fp-meal-card__visual">
        <button type="button" className="fp-meal-card__image-button" onClick={onOpen} aria-label={`Bekijk recept: ${recipe.name}`}><PlannerImage recipe={{ ...recipe, slots: [meal.slot] }} className="fp-meal-card__image" label={recipe.name} /></button>
        <span className="fp-meal-card__slot">{SLOT_LABELS[meal.slot]}</span>
        <button type="button" className={`fp-favorite-button${favorite ? ' is-favorite' : ''}`} aria-label={favorite ? `Verwijder ${recipe.name} uit favorieten` : `Bewaar ${recipe.name} als favoriet`} aria-pressed={favorite} onClick={() => controller.apply(toggleFavoriteRecipe(recipe.id))}><Heart size={18} fill={favorite ? 'currentColor' : 'none'} /></button>
      </div>
      <div className="fp-meal-card__body">
        <div className="fp-meal-card__labels">{recipe.cuisine ? <span>{CUISINE_LABELS[recipe.cuisine]}</span> : null}<span><Clock3 size={13} aria-hidden="true" />{meal.fromFreezerId ? 'Doorwarmen' : `${recipe.totalMinutes} min`}</span></div>
        <button type="button" className="fp-recipe-title-button" onClick={onOpen}><h3>{recipe.name}</h3></button>
        <div className="fp-meal-card__macros">{details ? <><span><strong>{nlNumber(details.nutrition.totals.kcal)}</strong> kcal</span><span><strong>{nlNumber(details.nutrition.totals.protein)} g</strong> eiwit</span></> : null}</div>
        {meal.leftoverOfMealId || meal.fromFreezerId || recipe.treat || meal.extraUse === 'freeze' ? <div className="fp-meal-card__notes">{meal.leftoverOfMealId ? <span>Restje van eerder</span> : null}{meal.fromFreezerId ? <span><Snowflake size={12} />Uit de vriezer</span> : null}{recipe.treat ? <span>Vrije maaltijd</span> : null}{meal.extraUse === 'freeze' ? <span>+{meal.extraServings} portie invriezen</span> : null}</div> : null}
        <div className="fp-meal-card__actions"><button type="button" className="fp-view-recipe" onClick={onOpen}><Utensils size={15} aria-hidden="true" />Bekijk recept</button>{editable ? <button type="button" className="fp-swap-recipe" onClick={() => controller.apply(replacePlannerMeal(meal.id))} aria-label={`Vervang gerecht: ${recipe.name}`}><Shuffle size={14} aria-hidden="true" />Vervang</button> : null}</div>
        <div className="fp-meal-card__eaten"><EatenControls meal={meal} controller={controller} compact />{meal.extraUse === 'freeze' && meal.date <= today ? <button type="button" className="p73-btn ghost small" onClick={() => controller.apply(freezeMealPortions(meal.id, meal.extraServings ?? 1))}><Snowflake size={14} />Ingevroren</button> : null}</div>
      </div>
    </article>
  );
}

function MenuCard({ cycle, controller, planner }: { cycle: PlanningCycle; controller: AppController; planner: FoodPlannerController }) {
  const { data } = controller;
  const plan = data.mealPlans.find((item) => item.id === cycle.mealPlanId);
  const recipes = useMemo(() => new Map(allRecipes(data).map((recipe) => [recipe.id, recipe])), [data]);
  const today = amsterdamDate();
  const [chosenDate, setChosenDate] = useState<string>('');
  const [openMealId, setOpenMealId] = useState<string | null>(null);
  if (!plan) return null;
  const dates = [...new Set(plan.meals.map((meal) => meal.date))].sort();
  const activeDate = dates.includes(chosenDate) ? chosenDate : dates.find((date) => date >= today) ?? dates[0];
  const meals = plan.meals.filter((meal) => meal.date === activeDate).sort((a, b) => a.order - b.order);
  const openMeal = plan.meals.find((meal) => meal.id === openMealId);
  const openRecipe = openMeal ? recipes.get(openMeal.recipeId) : null;
  const replaced = Boolean(cycle.cartStaleAt && cycle.cartStaleAt > (cycle.cartSyncedAt ?? ''));
  return (
    <section className="fp-menu-section" id="fp-menu" aria-labelledby="fp-menu-heading">
      <div className="fp-section-head">
        <div><p className="fp-eyebrow">Jouw komende dagen</p><h2 id="fp-menu-heading">Lekker voor je uitgedacht.</h2><p className="fp-section-intro">{shortDate(plan.startDate)} t/m {shortDate(dates.at(-1) ?? plan.startDate)} · rond {nlNumber(plan.targets.kcal)} kcal en {plan.targets.protein} g eiwit per dag.</p></div>
        <span className="fp-menu-count"><ChefHat size={16} aria-hidden="true" />{new Set(plan.meals.map((meal) => meal.recipeId)).size} gerechten</span>
      </div>
      {replaced ? <div style={{ marginBottom: 12 }}><Notice tone="info" title="Menu gewijzigd">Werk het mandje bij zodat de boodschappen kloppen. <button type="button" className="p73-btn ghost small" disabled={planner.busy != null} onClick={() => void planner.updateCart(cycle.id)}>{planner.busy === 'cart' ? <Spinner /> : <RefreshCw size={14} />}Werk mandje bij</button></Notice></div> : null}
      <div className="fp-day-picker" role="group" aria-label="Kies je menudag">{dates.map((date) => <button key={date} type="button" aria-pressed={activeDate === date} className={activeDate === date ? 'is-selected' : ''} onClick={() => setChosenDate(date)}><strong>{dayLabel(date, today)}</strong><span>{shortDate(date)}</span>{activeDate === date ? <i aria-hidden="true" /> : null}</button>)}</div>
      <div className="fp-main-meal-grid">{meals.filter((meal) => meal.slot !== 'snack').map((meal) => { const recipe = recipes.get(meal.recipeId); return recipe ? <VisualMealCard key={meal.id} meal={meal} recipe={recipe} controller={controller} onOpen={() => setOpenMealId(meal.id)} /> : null; })}</div>
      {meals.some((meal) => meal.slot === 'snack') ? <div className="fp-snack-section"><p className="fp-eyebrow">Iets lekkers tussendoor</p><div className="fp-snack-meal-grid">{meals.filter((meal) => meal.slot === 'snack').map((meal) => { const recipe = recipes.get(meal.recipeId); return recipe ? <VisualMealCard key={meal.id} meal={meal} recipe={recipe} controller={controller} compact onOpen={() => setOpenMealId(meal.id)} /> : null; })}</div></div> : null}
      {cycle.drinks.length || cycle.household.length ? <div className="fp-menu-extras"><Package size={18} aria-hidden="true" /><div>{cycle.drinks.length ? <p><strong>Ook meegenomen</strong> {cycle.drinks.map(ingredientName).join(' · ')}</p> : null}{cycle.household.length ? <p><strong>Voor thuis</strong> {cycle.household.map(ingredientName).join(' · ')}</p> : null}</div></div> : null}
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
      <div className="p73-card-head"><div><p className="p73-kicker">30 seconden</p><h2>Hoe was het menu?</h2><p>Eén keer “niet meer” blokkeert alleen dat gerecht. Vervangen of overslaan telt maar licht mee.</p></div><Sparkles size={20} color="var(--muted)" /></div>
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
  const decision = decideRun(new Date(), state.settings, state.cycles, 'manual');
  const running = planner.busy === 'research' || planner.researchStatus?.runInProgress;
  return (
    <header className="fp-chef-hero">
      <div className="fp-chef-hero__copy">
        <p className="fp-eyebrow"><span className="fp-chef-mark"><ChefHat size={17} aria-hidden="true" /></span>{cycle ? `Cyclus ${shortDate(cycle.startDate)} – ${shortDate(cycle.endDate)}` : 'Volgende cyclus'}</p>
        <h2>{cycle ? 'Jouw menu voor de komende dagen' : 'Plan je volgende maaltijden'}</h2>
        <div className="fp-chef-hero__actions">{cycle ? <a href="#fp-menu" className="p73-btn primary"><Utensils size={17} aria-hidden="true" />Bekijk jouw menu</a> : <button type="button" className="p73-btn primary" disabled={planner.busy != null || !decision.run} onClick={() => void planner.runNow()}>{planner.busy === 'run' ? <Spinner /> : <ChefHat size={17} aria-hidden="true" />}Maak mijn menu</button>}<span className="fp-hero-budget">{euro(state.settings.foodBudgetCents)}<small>eten & drinken / {state.settings.cycleLengthDays} dagen</small></span></div>
        <p className="fp-hero-footnote">{running ? <><Spinner size={14} />Je chef zoekt nieuwe inspiratie…</> : <><CalendarClock size={15} aria-hidden="true" />{cycle ? `Menu vanaf ${shortDate(cycle.mealWindowStart)}` : `Volgende cyclus: ${shortDate(state.settings.firstCycleDate > today ? state.settings.firstCycleDate : nextCycleStart(today, state.settings))}`}</>}</p>
      </div>
      <div className="fp-chef-hero__visual"><PlannerImage kind="hero" className="fp-chef-hero__image" priority /></div>
    </header>
  );
}

function Overview({ controller, planner, shopping }: { controller: AppController; planner: FoodPlannerController; shopping: ShoppingController }) {
  const state = plannerState(controller.data);
  const today = amsterdamDate();
  const cycle = currentCycle(state, today);
  const decision = decideRun(new Date(), state.settings, state.cycles, 'manual');
  const previous = [...state.cycles].filter((item) => item.endDate < today && !item.feedbackId).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const status = cycle ? STATUS_LABELS[cycle.status] : null;
  return (
    <div className="fp-overview">
      <PlannerHero controller={controller} cycle={cycle} planner={planner} />
      {cycle ? <MenuCard key={cycle.id} cycle={cycle} controller={controller} planner={planner} /> : null}
      <div className="fp-logistics-grid">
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
            <button type="button" className="p73-btn primary" disabled={planner.busy != null || !decision.run} onClick={() => void planner.runNow()}>{planner.busy === 'run' ? <Spinner /> : <ChefHat size={16} />}Plan nu</button></div>
        </article>}
        {cycle ? <DeliveryCard cycle={cycle} controller={controller} planner={planner} shopping={shopping} /> : null}
        {cycle ? <BudgetCard cycle={cycle} /> : null}
      </div>
      <div className="fp-stock-prompts"><SpiceSetupCard controller={controller} /><QuestionsCard controller={controller} /></div>
      {previous ? <FeedbackCard key={previous.id} cycle={previous} controller={controller} /> : null}
      <details className="fp-chef-backstage"><summary><span className="fp-chef-mark"><Sparkles size={17} aria-hidden="true" /></span><span><strong>Wat je chef heeft uitgezocht</strong><small>Onderzoek, ontdekkingen en je groeiende repertoire</small></span></summary><div className="fp-chef-backstage__content"><ResearchPanel planner={planner} /><CulinaryPanel knowledge={planner.researchStatus?.culinary} compact /></div></details>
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

function TasteTab({ controller }: { controller: AppController }) {
  const taste = plannerState(controller.data).taste;
  const learned = Object.entries(taste.ingredientScores).filter(([, score]) => Math.abs(score) >= 0.1).sort((a, b) => b[1] - a[1]);
  return (
    <div className="p73-stack" style={{ gap: 18 }}>
      <article className="p73-card">
        <div className="p73-card-head"><div><h2>Favoriete ingrediënten</h2><p>Voorkeuren, geen verplichting: ze komen vaker voor.</p></div></div>
        <div className="chip-set">{FAVORITE_OPTIONS.filter((id) => getIngredient(id)).map((id) => <button key={id} type="button" className={`chip-toggle${taste.favoriteIngredients.includes(id) ? ' on' : ''}`} onClick={() => controller.apply(updateTaste({ favoriteIngredients: toggleInList(taste.favoriteIngredients, id) }))}>{ingredientName(id)}</button>)}</div>
      </article>
      <article className="p73-card">
        <div className="p73-card-head"><div><h2>Minder graag</h2><p>Deze stijlen komen zelden voor; rijst blijft mogelijk, met mate.</p></div></div>
        <div className="chip-set">{STYLE_OPTIONS.map(([id, label]) => <button key={id} type="button" className={`chip-toggle${taste.dislikedStyles.includes(id) ? ' on' : ''}`} onClick={() => controller.apply(updateTaste({ dislikedStyles: toggleInList(taste.dislikedStyles, id) }))}>{label}</button>)}</div>
      </article>
      <article className="p73-card">
        <div className="p73-card-head"><div><h2>Keukens</h2><p>Kies wat je vaker wilt zien.</p></div></div>
        <div className="chip-set">{(Object.keys(CUISINE_LABELS) as Cuisine[]).map((id) => <button key={id} type="button" className={`chip-toggle${taste.preferredCuisines.includes(id) ? ' on' : ''}`} onClick={() => controller.apply(updateTaste({ preferredCuisines: toggleInList(taste.preferredCuisines, id) }))}>{CUISINE_LABELS[id]}</button>)}</div>
      </article>
      <article className="p73-card">
        <div className="p73-card-head"><div><h2>Geleerd</h2><p>Langzaam bijgesteld uit je feedback en keuzes. Portiefactor: {nlNumber(taste.portionFactor, 2)}×.</p></div></div>
        {learned.length ? <div className="chip-set">{learned.map(([id, score]) => <span key={id} className={`pill ${score > 0 ? 'good' : 'warn'}`}>{ingredientName(id)} {score > 0 ? '+' : ''}{nlNumber(score, 2)}</span>)}</div> : <p className="muted">Nog niets geleerd.</p>}
      </article>
    </div>
  );
}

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

export function FoodPlannerPage({ controller, planner, shopping, tab, setTab }: { controller: AppController; planner: FoodPlannerController; shopping: ShoppingController; tab: string; setTab: (tab: string) => void }) {
  const active = TABS.some((item) => item.id === tab) ? tab : 'overview';
  const signedOut = controller.syncStatus === 'auth_required' || controller.syncStatus === 'local_only';
  return (
    <section className="page p73 food-planner-visual">
      <header className="p73-title">
        <div><p className="p73-kicker">Maaltijden, onderzoek en boodschappen</p><h1>Food Planner</h1></div>
      </header>
      <div className="subnav" role="tablist" aria-label="Food Planner">{TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={active === item.id} className={active === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
      {signedOut ? <Notice tone="warn" title="Niet ingelogd">Log in om automatisch te plannen, je voorraad te bewaren en je Picnic-mandje te laten vullen.<br /><SignInLink /></Notice> : null}
      {planner.message && !signedOut ? <Notice tone={planner.message.tone} title={planner.message.text} /> : null}
      {shopping.isDemo ? <Notice tone="info" title="Demo-modus">Producten en prijzen zijn voorbeelden. Koppel Picnic in Instellingen voor echte prijzen en je eigen mandje.</Notice> : null}
      {active === 'overview' ? <Overview controller={controller} planner={planner} shopping={shopping} /> : null}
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
