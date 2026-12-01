import { useState } from 'react';
import { BookOpen, Clock3, ExternalLink, Heart, Search, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { AppController } from '../../state/useAppData';
import type { MealHistoryEntry } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';
import { CUISINE_LABELS, rateRecipe, updateTaste } from '../../lib/foodPlanner/actions';
import { plannerState } from '../../lib/foodPlanner/cycle';
import { favoriteDishes } from '../../lib/foodPlanner/history';
import { recentNoveltyShare } from '../../lib/foodPlanner/variety';
import { nlNumber, shortDate } from '../../lib/project73/format';
import { SLOT_LABELS } from '../../lib/project73/mealPlanner';
import { allRecipes, mealDetails } from '../../lib/project73/selectors';
import { PlannerImage } from './PlannerImage';
import { RecipeDetails } from './RecipeDetails';
import { Stat } from './ui';
import './PlannerLibrary.css';

const OUTCOME_LABELS = { planned: 'Gepland', eaten: 'Gegeten', skipped: 'Overgeslagen', replaced: 'Vervangen', frozen: 'Ingevroren', discarded: 'Weggegooid' } as const;
type HistoryFilter = 'all' | 'favorite' | 'tried' | 'new';

function cuisineLabel(cuisine: string | null | undefined) {
  return cuisine && cuisine in CUISINE_LABELS ? CUISINE_LABELS[cuisine as keyof typeof CUISINE_LABELS] : cuisine ?? 'Keuken onbekend';
}
function sourceHref(value: string | undefined) {
  if (!value) return null;
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}

function LibraryFilters({ query, onQuery, cuisine, onCuisine, cuisines, filter, onFilter }: {
  query: string; onQuery: (value: string) => void; cuisine: string; onCuisine: (value: string) => void;
  cuisines: string[]; filter: HistoryFilter; onFilter: (value: HistoryFilter) => void;
}) {
  return <>
    <div className="culinary-library-filters">
      <label className="culinary-search"><span>Zoek een gerecht</span><div><Search size={17} aria-hidden="true" /><input type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Naam, smaak of keuken" /></div></label>
      <label className="culinary-cuisine">Keuken<select value={cuisine} onChange={(event) => onCuisine(event.target.value)}><option value="all">Alle keukens</option>{cuisines.map((value) => <option key={value} value={value}>{cuisineLabel(value)}</option>)}</select></label>
    </div>
    <div className="culinary-filter-pills" role="group" aria-label="Filter maaltijdgeschiedenis">{([['all', 'Alles'], ['favorite', 'Favoriet'], ['tried', 'Geprobeerd'], ['new', 'Nieuw']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => onFilter(id)}>{id === 'favorite' ? <Heart size={14} aria-hidden="true" /> : id === 'new' ? <Sparkles size={14} aria-hidden="true" /> : null}{label}</button>)}</div>
  </>;
}

function HistoryCard({ entry, recipe, favorite, rating, controller, onOpen }: {
  entry: MealHistoryEntry; recipe: Recipe | undefined; favorite: boolean; rating: MealHistoryEntry['rating'];
  controller: AppController; onOpen: (id: string) => void;
}) {
  const image = <PlannerImage recipe={recipe ?? { name: entry.name, cuisine: entry.cuisine ?? undefined, method: entry.method, mainProtein: entry.mainIngredients[0] }} label={entry.name} showAttribution />;
  const source = sourceHref(entry.source.url);
  return <article className="culinary-recipe-card">
    <div className="culinary-recipe-card__photo">
      {image}
      <div className="culinary-recipe-card__badges">{favorite ? <span className="culinary-photo-badge culinary-photo-badge--favorite"><Heart size={13} fill="currentColor" aria-hidden="true" />Favoriet</span> : null}{entry.wasNew ? <span className="culinary-photo-badge"><Sparkles size={13} aria-hidden="true" />Nieuw bij deze maaltijd</span> : null}</div>
    </div>
    <div className="culinary-recipe-card__body">
      <p className="culinary-eyebrow">{cuisineLabel(entry.cuisine)} · {SLOT_LABELS[entry.slot]}</p>
      <h3>{recipe ? <button type="button" className="culinary-recipe-title-button" onClick={() => onOpen(recipe.id)}>{entry.name}</button> : entry.name}</h3>
      <div className="culinary-history-caption"><span>{shortDate(entry.plannedFor)}</span><span className={`pill ${entry.outcome === 'eaten' ? 'good' : ''}`}>{OUTCOME_LABELS[entry.outcome]}</span><span><Clock3 size={13} aria-hidden="true" /> {entry.totalMinutes} min</span></div>
      <p className="culinary-card-nutrition">{entry.nutrition.kcal} kcal · {entry.nutrition.protein} g eiwit voor deze {entry.outcome === 'eaten' ? 'gegeten' : 'geplande'} portie</p>
      <div className="culinary-history-actions" role="group" aria-label={`Beoordeel ${entry.name}`}>
        <button type="button" className={`p73-btn secondary small${rating === 'liked' ? ' active' : ''}`} aria-pressed={rating === 'liked'} onClick={() => controller.apply(rateRecipe(entry.recipeId, rating === 'liked' ? undefined : 'liked'))}><ThumbsUp size={15} aria-hidden="true" />Lekker</button>
        <button type="button" className={`p73-btn ghost small${rating === 'disliked' ? ' active' : ''}`} aria-pressed={rating === 'disliked'} onClick={() => controller.apply(rateRecipe(entry.recipeId, rating === 'disliked' ? undefined : 'disliked'))}><ThumbsDown size={15} aria-hidden="true" />Minder</button>
        {recipe ? <button type="button" className="p73-btn ghost small" onClick={() => onOpen(recipe.id)}>Bekijk recept</button> : source ? <a href={source} target="_blank" rel="noreferrer noopener" className="p73-btn ghost small"><ExternalLink size={14} aria-hidden="true" />Receptbron</a> : null}
      </div>
    </div>
  </article>;
}

export function PlannerHistory({ controller }: { controller: AppController }) {
  const state = plannerState(controller.data);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('all');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [limit, setLimit] = useState(40);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const recipes = new Map(allRecipes(controller.data).map((recipe) => [recipe.id, recipe]));
  const selectedRecipe = selectedId ? recipes.get(selectedId) : undefined;
  const favorites = new Set(favoriteDishes(state, controller.data.favoriteRecipeIds));
  const ratings = new Map(state.history.map((entry) => [entry.recipeId, entry.rating]));
  const cuisines = [...new Set(state.history.map((entry) => entry.cuisine).filter((value): value is NonNullable<typeof value> => Boolean(value)))].sort((a, b) => cuisineLabel(a).localeCompare(cuisineLabel(b), 'nl'));
  const entries = [...state.history].sort((a, b) => b.plannedFor.localeCompare(a.plannedFor)).filter((entry) => (cuisine === 'all' || entry.cuisine === cuisine)
    && (filter === 'all' || (filter === 'favorite' ? favorites.has(entry.recipeId) : filter === 'tried' ? entry.outcome === 'eaten' : entry.wasNew))
    && `${entry.name} ${entry.flavors.join(' ')} ${cuisineLabel(entry.cuisine)}`.toLocaleLowerCase('nl').includes(query.trim().toLocaleLowerCase('nl')));
  const share = recentNoveltyShare(state.history, state.cycles.map((cycle) => cycle.startDate).sort().slice(-4));
  return <div className="p73-stack" style={{ gap: 18 }}>
    <article className="p73-card"><div className="stat-row">
      <Stat label="Nieuwe gerechten (laatste 4 cycli)" value={share == null ? '—' : `${Math.round(share * 100)}%`} hint={`doel ${Math.round(state.settings.noveltyTarget * 100)}%`} />
      <Stat label="Zelfde gerecht pas weer na" value={`${state.settings.cooldownDays} dagen`} />
      <Stat label="Gerechten in geschiedenis" value={nlNumber(new Set(state.history.map((entry) => entry.recipeId)).size)} />
    </div></article>
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Je eigen kookboek</p><h2>Wat kwam er op tafel?</h2><p>Plannen, proeven en ontdekken. Je beoordelingen helpen bij je volgende menu.</p></div><BookOpen size={22} aria-hidden="true" color="var(--muted)" /></div>
      <LibraryFilters query={query} onQuery={(value) => { setQuery(value); setLimit(40); }} cuisine={cuisine} onCuisine={(value) => { setCuisine(value); setLimit(40); }} cuisines={cuisines} filter={filter} onFilter={(value) => { setFilter(value); setLimit(40); }} />
      <p className="culinary-filter-hint muted">Nieuw: bij het plannen nog onbekend. Geprobeerd: als gegeten vastgelegd. De filters doorzoeken je hele geschiedenis.</p>
      {entries.length ? <div className="culinary-recipe-grid">{entries.slice(0, limit).map((entry) => <HistoryCard key={entry.id} entry={entry} recipe={recipes.get(entry.recipeId)} favorite={favorites.has(entry.recipeId)} rating={ratings.get(entry.recipeId)} controller={controller} onOpen={setSelectedId} />)}</div> : <div className="culinary-empty"><BookOpen size={26} aria-hidden="true" /><h3>{state.history.length ? 'Geen maaltijden met deze filters' : 'Hier groeit je kookverhaal'}</h3><p>{state.history.length ? 'Probeer een andere keuken, zoekterm of selectie.' : 'Zodra je een menu plant, verschijnen je gerechten hier.'}</p>{state.history.length ? <button type="button" className="p73-btn secondary" onClick={() => { setQuery(''); setCuisine('all'); setFilter('all'); }}>Wis filters</button> : null}</div>}
      {entries.length > limit ? <button type="button" className="p73-btn secondary" style={{ marginTop: 18 }} onClick={() => setLimit((value) => value + 40)}>Toon meer maaltijden</button> : null}
      <p className="muted culinary-filter-hint" role="status">{Math.min(limit, entries.length)} van {entries.length} maaltijden zichtbaar.</p>
    </article>
    {selectedRecipe ? <RecipeDetails key={selectedRecipe.id} recipe={selectedRecipe} controller={controller} onClose={() => setSelectedId(null)} /> : null}
  </div>;
}

export function PlannerFavorites({ controller }: { controller: AppController }) {
  const state = plannerState(controller.data);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const recipes = new Map(allRecipes(controller.data).map((recipe) => [recipe.id, recipe]));
  const favorites = favoriteDishes(state, controller.data.favoriteRecipeIds);
  const latest = new Map(state.history.map((entry) => [entry.recipeId, entry]));
  const nameFor = (id: string) => recipes.get(id)?.name ?? latest.get(id)?.name ?? 'Opgeslagen gerecht';
  const cuisineFor = (id: string) => recipes.get(id)?.cuisine ?? latest.get(id)?.cuisine;
  const cuisines = [...new Set(favorites.map(cuisineFor).filter((value): value is NonNullable<typeof value> => Boolean(value)))].sort((a, b) => cuisineLabel(a).localeCompare(cuisineLabel(b), 'nl'));
  const visible = favorites.filter((id) => (cuisine === 'all' || cuisineFor(id) === cuisine) && `${nameFor(id)} ${cuisineLabel(cuisineFor(id))}`.toLocaleLowerCase('nl').includes(query.trim().toLocaleLowerCase('nl')));
  const selectedRecipe = selectedId ? recipes.get(selectedId) : undefined;
  return <div className="p73-stack" style={{ gap: 18 }}>
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Graag nog eens</p><h2>Jouw favoriete gerechten</h2><p>Bewaard of geleerd uit je feedback. Ze kunnen terugkomen na {state.settings.cooldownDays} dagen.</p></div><Heart size={22} aria-hidden="true" color="var(--favorite)" /></div>
      <div className="culinary-library-filters"><label className="culinary-search"><span>Zoek in favorieten</span><div><Search size={17} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Welk gerecht zoek je?" /></div></label><label className="culinary-cuisine">Keuken<select value={cuisine} onChange={(event) => setCuisine(event.target.value)}><option value="all">Alle keukens</option>{cuisines.map((value) => <option key={value} value={value}>{cuisineLabel(value)}</option>)}</select></label></div>
      {visible.length ? <div className="culinary-recipe-grid">{visible.map((id) => {
        const recipe = recipes.get(id);
        const entry = latest.get(id);
        const details = recipe ? mealDetails(controller.data, { recipeId: id, servings: 1 }) : null;
        return <article className="culinary-recipe-card" key={id}>
          <div className="culinary-recipe-card__photo"><PlannerImage recipe={recipe ?? { name: nameFor(id), cuisine: entry?.cuisine ?? undefined }} label={nameFor(id)} showAttribution /><div className="culinary-recipe-card__badges"><span className="culinary-photo-badge culinary-photo-badge--favorite"><Heart size={13} fill="currentColor" aria-hidden="true" />Favoriet</span></div></div>
          <div className="culinary-recipe-card__body"><p className="culinary-eyebrow">{cuisineLabel(cuisineFor(id))}</p><h3>{nameFor(id)}</h3><div className="culinary-card-meta">{recipe ? <span><Clock3 size={14} aria-hidden="true" />{recipe.totalMinutes} min</span> : null}{entry?.eatenOn ? <span>Laatst gegeten {shortDate(entry.eatenOn)}</span> : null}</div>{details ? <p className="culinary-card-nutrition">Geschat per basisportie: {nlNumber(details.nutrition.totals.kcal)} kcal · {nlNumber(details.nutrition.totals.protein)} g eiwit</p> : null}{recipe ? <button type="button" className="p73-btn secondary" onClick={() => setSelectedId(id)}>Bekijk recept</button> : <p className="muted culinary-filter-hint">De volledige receptgegevens zijn niet beschikbaar op dit apparaat.</p>}</div>
        </article>;
      })}</div> : <div className="culinary-empty"><Heart size={26} aria-hidden="true" /><h3>{favorites.length ? 'Geen favorieten met deze filters' : 'Bewaar wat je lekker vindt'}</h3><p>{favorites.length ? 'Kies een andere keuken of zoekterm.' : 'Bewaar een recept met het hartje of geef “Lekker” in je feedback.'}</p></div>}
      <p className="muted culinary-filter-hint" role="status">{visible.length} favoriete gerechten.</p>
    </article>
    <article className="p73-card">
      <div className="p73-card-head"><div><h2>Liever niet meer</h2><p>Deze gerechten heb je expliciet uitgesloten.</p></div></div>
      {state.taste.blockedRecipeIds.length ? state.taste.blockedRecipeIds.map((id) => <div key={id} className="p73-row between" style={{ padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}><span>{nameFor(id)}</span><button type="button" className="p73-btn secondary small" onClick={() => controller.apply(updateTaste({ blockedRecipeIds: state.taste.blockedRecipeIds.filter((item) => item !== id) }))}>Toch weer toestaan</button></div>) : <p className="muted">Geen uitgesloten gerechten.</p>}
    </article>
    {selectedRecipe ? <RecipeDetails key={selectedRecipe.id} recipe={selectedRecipe} controller={controller} onClose={() => setSelectedId(null)} /> : null}
  </div>;
}
