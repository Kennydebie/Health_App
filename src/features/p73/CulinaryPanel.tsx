import { useState } from 'react';
import { BookOpen, Clock3, ExternalLink, Heart, Search, Sparkles } from 'lucide-react';
import type { CulinaryProductView, CulinaryRecipeView, CulinaryStatus } from '../../types/culinary';
import { CUISINE_LABELS } from '../../lib/foodPlanner/actions';
import { euro, nlNumber } from '../../lib/project73/format';
import { api, friendlyError } from '../../lib/project73/api';
import { Notice, Spinner, Stat } from './ui';
import { PlannerImage } from './PlannerImage';
import './PlannerLibrary.css';

const ACCESS_LABELS: Record<CulinaryRecipeView['sourceAccess'], string> = {
  web_page: 'Webpagina geraadpleegd', video_metadata: 'Titel en videobeschrijving',
  video_transcript: 'Videotranscript geraadpleegd', search_result: 'Zoekresultaat geraadpleegd', unknown: 'Broninformatie beperkt',
};
const METHOD_LABELS: Record<string, string> = { no_cook: 'Zonder koken', oven: 'Oven', airfryer: 'Airfryer', pan: 'Pan', microwave: 'Magnetron', stovetop: 'Kookplaat', grill: 'Grill', one_pan: 'Eenpansgerecht', slow: 'Langzaam garen' };
const DIMENSION_LABELS = { chef: 'Maker', dish: 'Gerecht', ingredient: 'Ingrediënt', vegetable: 'Groente', sauce: 'Saus', method: 'Bereiding', cuisine: 'Keuken', flavor: 'Smaak' } as const;
const RATING_LABELS = { liked: 'Lekker gevonden', neutral: 'Neutraal beoordeeld', disliked: 'Minder lekker gevonden' } as const;
const DIFFICULTY_LABELS = { quick: 'Snel', normal: 'Alledaags', adventurous: 'Avontuurlijk' } as const;
const displayDate = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', year: 'numeric' });

function safeHref(value: string | null) {
  if (!value) return null;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function knownDate(value: string | null) { return value && Number.isFinite(Date.parse(value)) ? displayDate.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value)) : 'Nog niet'; }
function cuisineLabel(value: string | null) { return value && value in CUISINE_LABELS ? CUISINE_LABELS[value as keyof typeof CUISINE_LABELS] : value ?? 'Keuken onbekend'; }

function RecipeKnowledge({ recipe }: { recipe: CulinaryRecipeView }) {
  const href = safeHref(recipe.sourceUrl);
  return (
    <article className="culinary-recipe-card">
      <div className="culinary-recipe-card__photo">
        <PlannerImage recipe={{ id: recipe.id, photoKey: recipe.photoKey, name: recipe.name, image: recipe.image ?? undefined, imageMetadata: recipe.imageMetadata ?? undefined, cuisine: recipe.cuisine ?? undefined, method: recipe.method, slots: recipe.slots, mainProtein: recipe.mainProtein ?? undefined }} label={recipe.name} showAttribution />
        <div className="culinary-recipe-card__badges">{recipe.isFavorite ? <span className="culinary-photo-badge"><Heart size={13} fill="currentColor" aria-hidden="true" />Favoriet</span> : null}{!recipe.lastEatenAt ? <span className="culinary-photo-badge"><Sparkles size={13} aria-hidden="true" />Nog te proberen</span> : null}</div>
      </div>
      <div className="culinary-recipe-card__body">
      <div className="p73-row between" style={{ alignItems: 'start' }}>
        <div style={{ minWidth: 0, flex: 1 }}><p className="culinary-eyebrow">{cuisineLabel(recipe.cuisine)} · {METHOD_LABELS[recipe.method] ?? recipe.method}</p><h3>{recipe.name}</h3></div>
        {recipe.rating ? <span className={`pill ${recipe.rating === 'liked' ? 'good' : recipe.rating === 'disliked' ? 'warn' : ''}`}>{RATING_LABELS[recipe.rating]}</span> : null}
      </div>
      <div className="culinary-card-meta">{recipe.minutes != null ? <span><Clock3 size={14} aria-hidden="true" />{recipe.minutes} min</span> : null}{recipe.difficulty ? <span>{DIFFICULTY_LABELS[recipe.difficulty]}</span> : null}<span>{recipe.estimatedCostCents != null ? `${euro(recipe.estimatedCostCents)} per portie (schatting)` : 'Portiekosten onbekend'}</span></div>
      <p className="muted" style={{ margin: '8px 0', fontSize: 14 }}>{recipe.flavors.join(' · ') || 'Smaakprofiel nog niet vastgelegd'}</p>
      <p className="culinary-card-nutrition">{recipe.nutrition ? `Geschat per portie: ${nlNumber(recipe.nutrition.kcal)} kcal · ${nlNumber(recipe.nutrition.protein)} g eiwit · ${nlNumber(recipe.nutrition.fiber)} g vezels` : 'Voedingswaarden nog niet vastgelegd'}</p>
      <p className="muted" style={{ fontSize: 14, margin: '8px 0' }}>Laatst gepland: {knownDate(recipe.lastPlannedAt)} · laatst gegeten: {knownDate(recipe.lastEatenAt)}</p>
      <div className="p73-row" style={{ gap: 8 }}>
        {href ? <a href={href} target="_blank" rel="noreferrer noopener" className="p73-btn ghost small" style={{ overflowWrap: 'anywhere' }}><ExternalLink size={14} aria-hidden="true" />{recipe.sourceName || new URL(href).hostname}</a> : <span className="muted" style={{ fontSize: 14 }}>Geen receptbron vastgelegd</span>}
        <span className="muted" style={{ fontSize: 14 }}>{ACCESS_LABELS[recipe.sourceAccess]}</span>
      </div>
      <details className="culinary-recipe-details"><summary>Portie, ingrediënten en bereiding</summary><p className="muted" style={{ fontSize: 14 }}>Voedingswaarden zijn berekend uit deze hoeveelheden met de ingrediëntencatalogus en waar beschikbaar gecontroleerde Picnic-etiketten. Je geplande portie kan hiervan afwijken.</p><ul className="ingredient-list">{recipe.ingredients.map((item, index) => <li key={`${item.name}_${index}`}><span>{item.name}</span><span>{nlNumber(item.amount, 1)} {item.unit}</span></li>)}</ul><ol className="steps">{recipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol><p className="muted" style={{ fontSize: 14 }}>Portiekosten gebruiken bekende ingrediëntprijzen, zonder basisvoorraad en ongebruikte verpakkingsrestanten. Het aankoopbedrag voor hele verpakkingen staat bij je boodschappen.{recipe.costVerifiedAt ? ` Prijscontrole: ${knownDate(recipe.costVerifiedAt)}.` : ''}</p></details>
      </div>
    </article>
  );
}

function RecipeLibrary({ knowledge }: { knowledge: CulinaryStatus }) {
  const [older, setOlder] = useState<CulinaryRecipeView[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(() => knowledge.recipeNextOffset === undefined
    ? knowledge.recipeCount > knowledge.recipes.length ? knowledge.recipes.length : null
    : knowledge.recipeNextOffset);
  const [total, setTotal] = useState(knowledge.recipeCount);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('all');
  const [filter, setFilter] = useState<'all' | 'favorite' | 'tried' | 'new'>('all');
  const recipes = [...new Map([...knowledge.recipes, ...older].map((recipe) => [recipe.id, recipe])).values()];
  const cuisines = [...new Set(recipes.map((recipe) => recipe.cuisine).filter((value): value is NonNullable<typeof value> => Boolean(value)))].sort((a, b) => cuisineLabel(a).localeCompare(cuisineLabel(b), 'nl'));
  const visible = recipes.filter((recipe) => (cuisine === 'all' || recipe.cuisine === cuisine)
    && (filter === 'all' || (filter === 'favorite' ? recipe.isFavorite === true : filter === 'tried' ? Boolean(recipe.lastEatenAt) : !recipe.lastEatenAt))
    && `${recipe.name} ${recipe.flavors.join(' ')} ${cuisineLabel(recipe.cuisine)}`.toLocaleLowerCase('nl').includes(query.trim().toLocaleLowerCase('nl')));
  const loadOlder = async () => {
    if (nextOffset == null || loading) return;
    setLoading(true);
    setError(null);
    try {
      const page = await api.culinaryRecipes(nextOffset);
      setOlder((current) => [...new Map([...current, ...page.recipes].map((recipe) => [recipe.id, recipe])).values()]);
      setNextOffset(page.nextOffset);
      setTotal(page.total);
    } catch (cause) { setError(friendlyError(cause)); } finally { setLoading(false); }
  };
  return (
    <div>
      <div className="culinary-library-filters">
        <label className="culinary-search"><span>Zoek een recept</span><div><Search size={17} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Gerecht, smaak of keuken" /></div></label>
        <label className="culinary-cuisine">Keuken<select value={cuisine} onChange={(event) => setCuisine(event.target.value)}><option value="all">Alle keukens</option>{cuisines.map((value) => <option key={value} value={value}>{cuisineLabel(value)}</option>)}</select></label>
      </div>
      <div className="culinary-filter-pills" role="group" aria-label="Filter opgeslagen recepten">{([['all', 'Alles'], ['favorite', 'Favoriet'], ['tried', 'Geprobeerd'], ['new', 'Nieuw']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{id === 'favorite' ? <Heart size={14} aria-hidden="true" /> : id === 'new' ? <Sparkles size={14} aria-hidden="true" /> : null}{label}</button>)}</div>
      <p className="muted culinary-filter-hint">{visible.length} van {recipes.length} opgehaalde recepten · Nieuw betekent nog niet als gegeten vastgelegd.{nextOffset != null ? ' Laad oudere recepten om verder te zoeken.' : ''}</p>
      {visible.length ? <div className="culinary-recipe-grid">{visible.map((recipe) => <RecipeKnowledge key={recipe.id} recipe={recipe} />)}</div> : <div className="culinary-empty"><BookOpen size={24} aria-hidden="true" /><h3>{recipes.length ? 'Geen recepten met deze filters' : 'Je repertoire begint hier'}</h3><p>{recipes.length ? 'Kies een andere keuken of filter, of laad oudere recepten.' : 'Nieuwe onderzoeksrondes vullen je repertoire aan.'}</p>{recipes.length ? <button type="button" className="p73-btn secondary" onClick={() => { setQuery(''); setCuisine('all'); setFilter('all'); }}>Wis filters</button> : null}</div>}
      {error ? <div style={{ marginTop: 12 }}><Notice tone="warn" title={error} /></div> : null}
      {nextOffset != null ? <button type="button" className="p73-btn secondary" style={{ marginTop: 14 }} disabled={loading} onClick={() => void loadOlder()}>{loading ? <Spinner /> : <BookOpen size={16} aria-hidden="true" />}{loading ? 'Oudere recepten ophalen…' : 'Toon oudere recepten'}</button> : null}
      <p className="muted" role="status" style={{ fontSize: 14 }}>{recipes.length} van {total} opgeslagen recepten zichtbaar.</p>
      <p className="muted" style={{ fontSize: 14 }}>De bronstatus laat zien welke informatie beschikbaar was. Een aangepaste portie krijgt opnieuw berekende voedingswaarden.</p>
    </div>
  );
}

function ProductKnowledge({ product }: { product: CulinaryProductView }) {
  const evidence = [
    { label: 'Seizoensproduct', entry: product.seasonal },
    { label: 'Bijzonder product', entry: product.special },
    { label: 'Kant-en-klaar', entry: product.readyMeal },
    { label: 'Maaltijdpakket', entry: product.mealKit },
  ].filter((item) => item.entry?.value);
  return (
    <article className="culinary-product-card">
      <div className="p73-row between" style={{ alignItems: 'start' }}>
        <div className="culinary-product-card__photo"><PlannerImage kind="product" productId={product.productId} src={product.imageUrl} category={product.category} label={product.name} /></div>
        <div style={{ minWidth: 0, flex: 1 }}><h3 style={{ margin: '0 0 6px', fontSize: 17 }}>{product.name}</h3><p className="muted" style={{ margin: 0, fontSize: 14 }}>{[product.category?.replaceAll('_', ' '), product.packageSize || 'Verpakking onbekend', 'laatst gecontroleerd ' + knownDate(product.verifiedAt)].filter(Boolean).join(' · ')}</p></div>
        <strong className="num">{product.priceCents == null ? 'Prijs onbekend' : euro(product.priceCents)}</strong>
      </div>
      {product.nutrition ? <p className="muted" style={{ margin: '8px 0 0', fontSize: 14 }}>Picnic-etiket per 100 g/ml · {nlNumber(product.nutrition.kcal)} kcal · {nlNumber(product.nutrition.protein, 1)} g eiwit · {nlNumber(product.nutrition.fiber, 1)} g vezels</p> : null}
      <div className="chip-set" style={{ marginTop: 10 }}>
        {product.unavailable ? <span className="pill warn">Bij laatste controle niet beschikbaar</span> : null}
        {product.unavailable == null ? <span className="pill">Beschikbaarheid onbekend</span> : null}
        {product.promoLabel ? <span className="pill good">{product.promoLabel}</span> : null}
        {evidence.map((item) => <span key={item.label} className="pill">{item.label}</span>)}
      </div>
      {product.alternatives.length ? <p className="muted" style={{ margin: '10px 0 0', fontSize: 14 }}>Bekende alternatieven: {product.alternatives.map((alternative) => `${alternative.name}${alternative.priceCents != null ? ` (${euro(alternative.priceCents)})` : ''}`).join(' · ')}</p> : null}
      {evidence.length ? <details style={{ marginTop: 10 }}><summary style={{ cursor: 'pointer', fontSize: 16 }}>Waarom deze kenmerken?</summary><ul className="muted" style={{ margin: '8px 0 0', paddingLeft: 20 }}>{evidence.map((item) => <li key={item.label}>{item.label}: {item.entry?.evidence} · {knownDate(item.entry?.observedAt ?? null)}</li>)}</ul></details> : null}
    </article>
  );
}

export function CulinaryPanel({ knowledge, compact = false }: { knowledge: CulinaryStatus | undefined; compact?: boolean }) {
  const [tab, setTab] = useState<'recipes' | 'products' | 'variety'>('recipes');
  const [expanded, setExpanded] = useState(false);
  const discovery = knowledge?.currentDiscovery;
  const discoveryRecipe = discovery ? knowledge?.recipes.find((recipe) => recipe.id === discovery.recipeId) : null;
  const discoveryHref = safeHref(discoveryRecipe?.sourceUrl ?? null);
  const products = expanded ? knowledge?.products ?? [] : (knowledge?.products ?? []).slice(0, 8);
  return (
    <article className="p73-card">
      <div className="p73-card-head"><div><p className="p73-kicker">Je culinaire geheugen</p><h2>{compact ? 'Steeds meer om te ontdekken' : 'Recepten en productkennis'}</h2><p>Ontdekkingen en ervaringen blijven bewaard voor volgende plannen.</p></div><BookOpen size={22} color="var(--muted)" aria-hidden="true" /></div>
      {!knowledge ? <p className="muted">Culinaire kennis wordt opgehaald zodra je account is gesynchroniseerd.</p> : (
        <div className="p73-stack" style={{ gap: 16 }}>
          <div className="stat-row">
            <Stat label="Recepten in je repertoire" value={nlNumber(knowledge.recipeCount)} hint="in totaal opgeslagen" />
            <Stat label="Producten leren kennen" value={nlNumber(knowledge.productCount)} hint="eerdere Picnic-controles" />
            <Stat label="Keukens in 30 dagen" value={nlNumber(knowledge.repertoire.cuisines)} hint={`${knowledge.repertoire.meals} maaltijden in je geschiedenis`} />
          </div>
          {discovery ? <div className="culinary-discovery"><div className="culinary-discovery__photo"><PlannerImage recipe={{ id: discoveryRecipe?.id ?? discovery.recipeId, photoKey: discoveryRecipe?.photoKey, name: discovery.name, image: discoveryRecipe?.image ?? undefined, imageMetadata: discoveryRecipe?.imageMetadata ?? undefined, cuisine: discoveryRecipe?.cuisine ?? undefined, method: discoveryRecipe?.method, slots: discoveryRecipe?.slots, mainProtein: discoveryRecipe?.mainProtein ?? undefined }} label={discovery.name} showAttribution /></div><div className="culinary-discovery__body"><p className="p73-kicker"><Sparkles size={14} aria-hidden="true" /> Nieuw om te proberen</p><h3>{discovery.name}</h3><p>{discovery.reason}</p>{discoveryHref ? <a href={discoveryHref} target="_blank" rel="noreferrer noopener">{discoveryRecipe?.sourceName || 'Bekijk de receptbron'} <ExternalLink size={12} aria-hidden="true" /></a> : null}</div></div> : null}
          {knowledge.premium ? <Notice tone="info" title="Recente budgetuitzondering">{knowledge.premium.name} · {euro(knowledge.premium.cents)} extra · {knownDate(knowledge.premium.date)}. De kosten blijven zichtbaar bij de betreffende cyclus.</Notice> : compact ? null : <p className="muted" style={{ margin: 0 }}>Geen bewuste budgetuitzondering geregistreerd.</p>}
          {compact ? <p className="muted" style={{ margin: 0 }}>Bekijk je opgeslagen recepten, broninformatie en variatie bij Food Planner → Ontdekkingen.</p> : (
            <>
              <div className="subnav" role="group" aria-label="Culinaire kennis">{([['recipes', 'Recepten'], ['products', 'Producten'], ['variety', 'Variatie']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'active' : ''} onClick={() => { setTab(id); setExpanded(false); }}>{label}</button>)}</div>
              {tab === 'recipes' ? <RecipeLibrary key={`${knowledge.recipeCount}_${knowledge.recipes[0]?.id ?? 'empty'}`} knowledge={knowledge} /> : null}
              {tab === 'products' ? <div><p className="muted">Dit zijn eerdere productcontroles. De volgende mandje-update controleert prijzen en beschikbaarheid opnieuw.</p>{products.length ? <div className="culinary-product-grid">{products.map((product) => <ProductKnowledge key={product.productId} product={product} />)}</div> : <p className="muted">Nog geen Picnic-productkennis opgeslagen.</p>}{!expanded && knowledge.products.length > products.length ? <button type="button" className="p73-btn ghost" onClick={() => setExpanded(true)}>Toon meer bekende producten</button> : null}</div> : null}
              {tab === 'variety' ? <div className="p73-stack" style={{ gap: 14 }}>
                <h3 style={{ margin: 0 }}>Je repertoire in de afgelopen 30 dagen</h3>
                <div className="stat-row"><Stat label="Keukens" value={knowledge.repertoire.cuisines} /><Stat label="Bereidingswijzen" value={knowledge.repertoire.methods} /><Stat label="Smaakprofielen" value={knowledge.repertoire.flavors} /><Stat label="Hoofdingrediënten" value={knowledge.repertoire.mainIngredients} /><Stat label="Groenten" value={knowledge.repertoire.vegetables} /><Stat label="Sauzen" value={knowledge.repertoire.sauces} /><Stat label="Herhaalde gerechten" value={knowledge.repertoire.repeatedDishes} /></div>
                <p className="muted" style={{ margin: 0 }}>Deze aantallen komen uit je maaltijdgeschiedenis. Een ingrediënt kan terugkomen met een andere bereiding, saus of keuken.</p>
                {knowledge.repertoire.common.length ? <div><h3 style={{ margin: '0 0 10px' }}>Wat vaak terugkwam</h3><ul className="diff-list">{knowledge.repertoire.common.slice(0, 12).map((item) => <li key={`${item.dimension}_${item.label}`}><span>{item.label}<br /><small className="muted">{DIMENSION_LABELS[item.dimension]}</small></span><strong>{item.count}×</strong></li>)}</ul></div> : <p className="muted">Nog te weinig maaltijdgeschiedenis om patronen te laten zien.</p>}
              </div> : null}
            </>
          )}
        </div>
      )}
    </article>
  );
}
