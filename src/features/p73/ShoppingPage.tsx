import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, CalendarClock, Check, CircleSlash, ExternalLink, Leaf, PackageCheck, PiggyBank, RefreshCw, Search, ShieldCheck, ShoppingBasket, Undo2, Wallet } from 'lucide-react';
import type { AppController } from '../../state/useAppData';
import type { ShoppingController } from '../../state/useShopping';
import type { Page } from '../../components/AppShell';
import { Modal } from '../../components/Modal';
import { toDateKey } from '../../lib/date';
import { getIngredient } from '../../data/project73/ingredients';
import { budgetCategory } from '../../lib/foodPlanner/budget';
import { suggestSwaps, type SwapSuggestion } from '../../lib/project73/optimizer';
import { plannerContext } from '../../lib/project73/selectors';
import { describeQuantity } from '../../lib/project73/units';
import { euro, nlNumber, shortDate, timeWindow } from '../../lib/project73/format';
import type { CartLine, ShoppingItem } from '../../types/shopping';
import { DemoBanner, Notice, SignInLink, Spinner } from './ui';
import { PlannerImage } from './PlannerImage';
import './shoppingVisual.css';

const STATUS_TEXT: Record<ShoppingItem['status'], string> = {
  matched: '', unavailable: 'Niet leverbaar', no_match: 'Geen passend product', covered_by_pantry: 'In voorraad', staple_at_home: 'Basisvoorraad', removed: 'Niet bestellen', search_failed: 'Zoeken mislukt',
};

const PICNIC_APP_URL = 'https://picnic.app/nl/';
const SHOP_GROUPS = { food: 'Eten', drinks: 'Drinken', household: 'Huishouden', other: 'Overig' } as const;
const shopGroupEntries = Object.entries(SHOP_GROUPS) as Array<[keyof typeof SHOP_GROUPS, string]>;

interface ProductDetailView {
  productId?: string | null;
  name: string;
  category?: string | null;
  imageUrl?: string | null;
  quantity?: string | null;
  priceCents?: number | null;
  brand?: string | null;
  promo?: string | null;
  unavailable?: boolean;
  nutrition?: ShoppingItem['nutritionPer100'];
}

function ProductDialog({ product, close }: { product: ProductDetailView; close: () => void }) {
  const nutrition = product.nutrition;
  return <Modal open onClose={close} title={product.name} subtitle={product.brand ?? undefined} size="medium">
    <div className="p73 p75-shopping-dialog shop-detail">
      <PlannerImage kind="product" productId={product.productId} src={product.imageUrl} category={product.category} label={product.name} className="shop-detail__picture" />
      <div className="shop-detail__meta">
        {product.quantity ? <span>{product.quantity}</span> : null}
        {product.priceCents != null ? <strong>{euro(product.priceCents)}</strong> : null}
        {product.promo ? <span className="pill good">{product.promo}</span> : null}
        {product.unavailable ? <span className="pill warn">Niet leverbaar</span> : null}
        {nutrition ? <div className="macro-line"><span>{nlNumber(nutrition.kcal)} kcal</span><span>{nlNumber(nutrition.protein, 1)} g eiwit</span><span>{nlNumber(nutrition.fiber, 1)} g vezels</span><small className="muted">Per 100 g/ml volgens het Picnic-etiket</small></div> : null}
      </div>
    </div>
  </Modal>;
}

function ItemRow({ item, shopping, openProduct, checked = false, onCheck }: { item: ShoppingItem; shopping: ShoppingController; openProduct: (detail: ProductDetailView) => void; checked?: boolean; onCheck?: () => void }) {
  const line = item.lines[0];
  const product = line?.product;
  const inactive = item.status !== 'matched';
  const category = getIngredient(item.ingredientId)?.category;
  const productImage = shopping.status?.productImagesAllowed && product?.source === 'picnic' ? product.imageUrl : null;
  return (
    <div className={`shop-item${inactive ? ' muted' : ''}${checked ? ' is-checked' : ''}`}>
      {onCheck ? <button type="button" className="grocery-check" role="checkbox" aria-checked={checked} aria-label={`Afvinken: ${product?.name ?? item.name}`} onClick={onCheck}><span>{checked ? <Check size={18} aria-hidden="true" /> : null}</span></button> : <span className="grocery-check-spacer" />}
      <button type="button" className="shop-photo-button" aria-label={`Bekijk ${product?.name ?? item.name}`} onClick={() => openProduct({ productId: product?.source === 'picnic' ? product.productId : null, name: product?.name ?? item.name, category, imageUrl: productImage, quantity: product?.unitQuantity ?? describeQuantity(item.neededAmount, item.unit), priceCents: product?.priceCents, brand: product?.brand, promo: product?.promoLabel, unavailable: product?.isUnavailable, nutrition: item.nutritionPer100 })}>
        <PlannerImage kind="product" productId={product?.source === 'picnic' ? product.productId : null} src={productImage} category={category} label={product?.name ?? item.name} />
      </button>
      <div className="shop-item__main">
        <strong>{product ? product.name : item.name}</strong>
        <span>{item.status === 'matched' ? item.lines.map((entry) => `${entry.count} × ${entry.product.unitQuantity}`).join(' + ') : describeQuantity(item.netAmount, item.unit)}</span>
        {inactive ? <span className="grocery-item-status">{STATUS_TEXT[item.status]}</span> : null}
      </div>
      <div className="shop-item__price">
        {item.status === 'matched' ? <strong>{euro(item.costCents)}</strong> : null}
        {checked ? <span>Afgevinkt</span> : null}
      </div>
      <details className="grocery-item-details">
        <summary>Details{item.alternatives.length > 1 ? ' & alternatieven' : ''}</summary>
        <div className="grocery-item-facts">
          <p>Nodig voor je maaltijden: {describeQuantity(item.neededAmount, item.unit)}{item.pantryAmount > 0 ? ` · ${describeQuantity(item.pantryAmount, item.unit)} al in voorraad` : ''}.</p>
          {item.status === 'matched' ? <p>{euro(item.consumedCostCents)} is toegerekend aan wat je in dit plan gebruikt.{item.surplusAmount > 0 ? ` Er blijft ${describeQuantity(item.surplusAmount, item.unit)} over${item.wasteRisk === 'high' ? '; gebruik dit op tijd' : ' voor later'}.` : ''}</p> : null}
          {item.note ? <p>{item.note}</p> : null}
          <div className="p73-row">
            {item.status === 'matched' ? <button type="button" className="p73-btn ghost small" disabled={shopping.busy != null} onClick={() => void shopping.updateItem({ action: 'remove', ingredientId: item.ingredientId })}><CircleSlash size={14} />Niet nodig voor dit plan</button> : null}
            {item.status === 'removed' ? <button type="button" className="p73-btn ghost small" disabled={shopping.busy != null} onClick={() => void shopping.updateItem({ action: 'restore', ingredientId: item.ingredientId })}><Undo2 size={14} />Terugzetten</button> : null}
          </div>
        </div>
        {item.alternatives.length > (item.status === 'matched' ? 1 : 0) ? <div className="alt-list" aria-label={`Alternatieven voor ${item.name}`}>
            {item.alternatives.map((alternative) => {
              const count = Math.max(1, Math.ceil(item.netAmount / alternative.coverage - 1e-9));
              const selected = line?.product.productId === alternative.product.productId;
              return (
                <button key={alternative.product.productId} type="button" className={selected ? 'selected' : ''} aria-pressed={selected} disabled={alternative.product.isUnavailable || shopping.busy != null} onClick={() => void shopping.updateItem({ action: 'select', ingredientId: item.ingredientId, productId: alternative.product.productId, count })}>
                  <span className="shop-row-with-photo"><PlannerImage kind="product" productId={alternative.product.source === 'picnic' ? alternative.product.productId : null} className="shop-thumb-small" category={category} src={shopping.status?.productImagesAllowed && alternative.product.source === 'picnic' ? alternative.product.imageUrl : null} label={alternative.product.name} /><span><strong>{alternative.product.name}</strong> <span className="muted">{alternative.product.unitQuantity}{alternative.product.isUnavailable ? ' · niet leverbaar' : ''}{alternative.product.boughtBefore ? ' · eerder gekocht' : ''}</span></span></span>
                  <span>{euro(count * alternative.product.priceCents)}<small>{count} verpakking{count === 1 ? '' : 'en'}</small></span>
                </button>
              );
            })}
        </div> : null}
      </details>
    </div>
  );
}

const GROCERY_AISLES = [
  { id: 'fresh', name: 'Groente & fruit', categories: ['groente', 'fruit'] },
  { id: 'protein', name: 'Vlees & vis', categories: ['vlees_vis'] },
  { id: 'dairy', name: 'Zuivel & eieren', categories: ['zuivel', 'eieren'] },
  { id: 'bread', name: 'Brood & granen', categories: ['brood_granen'] },
  { id: 'pantry', name: 'Voorraadkast', categories: ['houdbaar', 'smeersels', 'kruiden_olie'] },
  { id: 'frozen', name: 'Diepvries', categories: ['diepvries'] },
  { id: 'drinks', name: 'Drinken', categories: ['dranken'] },
  { id: 'household', name: 'Huishouden', categories: ['huishouden'] },
  { id: 'other', name: 'Overig', categories: [] },
];
const aisleFor = (item: ShoppingItem) => GROCERY_AISLES.find((aisle) => aisle.categories.includes(getIngredient(item.ingredientId)?.category ?? ''))?.id ?? 'other';
const checkKey = (item: ShoppingItem) => JSON.stringify([item.ingredientId, item.lines.map(({ product, count }) => [product.productId, count]).sort()]);

function GroceryChecklist({ items, shopping, scope, openProduct }: { items: ShoppingItem[]; shopping: ShoppingController; scope: string | null; openProduct: (detail: ProductDetailView) => void }) {
  const sectionId = useId();
  const headings = useRef<Record<string, HTMLButtonElement | null>>({});
  const [stored, setStored] = useState<{ checks: string[]; persistent: boolean }>(() => {
    if (!scope || typeof window === 'undefined') return { checks: [], persistent: false };
    try { const raw: unknown = JSON.parse(window.localStorage.getItem(scope) ?? '[]'); return { checks: Array.isArray(raw) ? raw.filter((value): value is string => typeof value === 'string' && value.length < 1000).slice(0, 1000) : [], persistent: true }; }
    catch { return { checks: [], persistent: false }; }
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const checked = new Set(stored.checks);
  const count = items.filter((item) => checked.has(checkKey(item))).length;
  const toggle = (item: ShoppingItem) => {
    const key = checkKey(item);
    const next = new Set(stored.checks);
    if (next.has(key)) next.delete(key); else next.add(key);
    let persistent = false;
    if (scope) { try { window.localStorage.setItem(scope, JSON.stringify([...next].slice(-1000))); persistent = true; } catch { /* The checklist remains usable for this session. */ } }
    setStored({ checks: [...next], persistent });
    const aisle = aisleFor(item);
    if (items.filter((entry) => aisleFor(entry) === aisle).every((entry) => next.has(checkKey(entry)))) {
      setExpanded((current) => ({ ...current, [aisle]: false }));
      window.requestAnimationFrame(() => headings.current[aisle]?.focus({ preventScroll: true }));
    }
  };
  return <div className="grocery-checklist">
    <div className="grocery-checklist-progress"><span aria-live="polite">{count} van {items.length} afgevinkt</span><span>{stored.persistent ? 'Op dit apparaat' : 'Voor deze sessie'}</span><div aria-hidden="true"><i style={{ width: `${items.length ? count / items.length * 100 : 0}%` }} /></div></div>
    <p className="grocery-checklist-hint">Afvinken is je eigen checklist. Je mandje en bestelling staan daar los van.</p>
    {!items.length ? <p className="grocery-empty">Er staan geen producten klaar om af te vinken. Bekijk hieronder wat nog aandacht nodig heeft.</p> : null}
    {GROCERY_AISLES.map((aisle) => {
      const entries = items.filter((item) => aisleFor(item) === aisle.id);
      if (!entries.length) return null;
      const completed = entries.every((item) => checked.has(checkKey(item)));
      const open = expanded[aisle.id] ?? !completed;
      return <section key={aisle.id} className={`grocery-aisle${completed ? ' is-complete' : ''}`} aria-label={aisle.name}>
        <h3><button type="button" ref={(node) => { headings.current[aisle.id] = node; }} aria-expanded={open} aria-controls={`${sectionId}-${aisle.id}`} onClick={() => setExpanded((current) => ({ ...current, [aisle.id]: !open }))}><span>{aisle.name}</span><small>{completed ? <><Check size={14} aria-hidden="true" />Afgevinkt · {open ? 'sluiten' : 'bekijken'}</> : `${entries.filter((item) => checked.has(checkKey(item))).length}/${entries.length}`}</small></button></h3>
        <div id={`${sectionId}-${aisle.id}`} hidden={!open}>{entries.map((item) => <ItemRow key={item.ingredientId} item={item} shopping={shopping} openProduct={openProduct} checked={checked.has(checkKey(item))} onCheck={() => toggle(item)} />)}</div>
      </section>;
    })}
  </div>;
}

function cartFallback(line: CartLine): { group: keyof typeof SHOP_GROUPS; category?: string } {
  const name = line.name.toLowerCase();
  if (/wasmiddel|toiletpapier|keukenpapier|vaatwas|allesreiniger|tandpasta|shampoo|zeep|afwas|vuilniszak/.test(name)) return { group: 'household', category: 'huishouden' };
  if (/cola|thee|sap|limonade|koffie|water|frisdrank|kombucha/.test(name)) return { group: 'drinks', category: 'dranken' };
  return { group: 'other' };
}

export function ShoppingPage({ controller, shopping, navigate, intent, clearIntent, checkoutReturn, clearCheckoutReturn }: {
  controller: AppController;
  shopping: ShoppingController;
  navigate: (page: Page, sub?: string) => void;
  intent: string;
  clearIntent: () => void;
  checkoutReturn: string | null;
  clearCheckoutReturn: () => void;
}) {
  const { data } = controller;
  const today = toDateKey();
  const { plan, status, mealPlan, requirements, preview, syncResult, slots, attempt, busy, error } = shopping;
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [swapApplied, setSwapApplied] = useState(false);
  const [detailProduct, setDetailProduct] = useState<ProductDetailView | null>(null);
  const pollCount = useRef(0);
  const live = status?.mode === 'live';
  const connected = status?.connection?.status === 'connected';
  const needsDemoChoice = live && !connected;
  const planIsCurrent = Boolean(plan && mealPlan && plan.mealPlanId === mealPlan.id);

  useEffect(() => {
    if (intent !== 'prepare' || !status) return;
    clearIntent();
    if (!mealPlan || !requirements.length || shopping.signedOut) return;
    if (planIsCurrent) return;
    if (needsDemoChoice) return;
    void shopping.prepare();
  }, [intent, status, mealPlan, requirements.length, planIsCurrent, needsDemoChoice, shopping, clearIntent]);

  useEffect(() => {
    if (!checkoutReturn) return;
    let cancelled = false;
    const poll = async () => {
      const result = await shopping.pollAttempt(checkoutReturn);
      pollCount.current += 1;
      if (cancelled) return;
      if (result && (result.status === 'payment_pending' || result.status === 'confirming') && pollCount.current < 20) window.setTimeout(() => void poll(), 3000);
      else clearCheckoutReturn();
    };
    void poll();
    return () => { cancelled = true; };
    // Poll once per return; the shopping controller is stable enough for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutReturn]);

  const suggestions = useMemo<SwapSuggestion[]>(() => {
    if (!plan || !mealPlan || !planIsCurrent) return [];
    const input = { plan: mealPlan, shopping: plan, context: plannerContext(data, today), pantry: data.pantry, fromDate: today, staplesAtHome: data.planningPreferences.staplesAtHome };
    const waste = suggestSwaps(input, 'waste', 2);
    const budgetCents = plan.budgetCents;
    const cost = budgetCents != null && plan.totals.consumedCostCents > budgetCents ? suggestSwaps(input, 'cost', 2) : [];
    return [...waste, ...cost.filter((item) => !waste.some((other) => other.mealId === item.mealId))];
  }, [plan, mealPlan, planIsCurrent, data, today]);

  const applySwap = (suggestion: SwapSuggestion) => {
    controller.apply((current) => ({ ...current, mealPlans: current.mealPlans.map((item) => item.id === suggestion.plan.id ? suggestion.plan : item) }));
    setSwapApplied(true);
  };

  const groups = useMemo(() => {
    const items = plan?.items ?? [];
    return {
      buy: items.filter((item) => item.status === 'matched'),
      problems: items.filter((item) => item.status === 'unavailable' || item.status === 'no_match' || item.status === 'search_failed'),
      skipped: items.filter((item) => item.status === 'covered_by_pantry' || item.status === 'staple_at_home' || item.status === 'removed'),
    };
  }, [plan]);

  const cartTotal = syncResult?.cart.totalCents ?? preview?.cart.totalCents ?? null;
  const cartContents = syncResult?.cart ?? preview?.cart;
  const productsById = new Map((plan?.items ?? []).flatMap((item) => item.lines.map(({ product }) => [product.productId, { product, item }] as const)));
  const cartLinesById = new Map(cartContents?.lines.map((line) => [line.productId, line]));
  const productPhotosAllowed = status?.productImagesAllowed === true;
  const cartProducts = cartContents?.lines.map((line) => {
    const match = productsById.get(line.productId);
    const group = match ? { group: budgetCategory(match.item.ingredientId, getIngredient), category: getIngredient(match.item.ingredientId)?.category } : cartFallback(line);
    return { line, ...group, imageUrl: productPhotosAllowed && cartContents.source === 'picnic' ? line.imageUrl ?? match?.product.imageUrl : null };
  }) ?? [];
  const selectedSlot = slots?.find((slot) => slot.isSelected) ?? null;
  const checkoutAvailable = Boolean(status?.checkout.available && plan?.source === 'picnic');
  const checklistScope = controller.account?.id && !shopping.signedOut && plan
    ? `project75:grocery-checklist:v1:${encodeURIComponent(controller.account.id)}:${encodeURIComponent(plan.id)}` : null;
  const cartReviewed = Boolean(plan && ((syncResult?.status === 'synced' && syncResult.plan.version === plan.version)
    || (preview?.planVersion === plan.version && preview.diff.operations.length === 0)));
  const showPanel = (id: string) => {
    const element = document.getElementById(id);
    element?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    element?.focus({ preventScroll: true });
  };

  if (!mealPlan) {
    return (
      <section className="page p73 p75-shopping">
        <header className="p73-title"><div><p className="p73-kicker">Boodschappen</p><h1>Eerst een plan</h1><p>De boodschappenlijst volgt uit je maaltijdplan.</p></div></header>
        <div className="p73-card"><div className="empty-p73"><ShoppingBasket size={34} /><h3>Nog geen maaltijden gepland</h3><p>Plan je maaltijden; daarna zoekt de app de juiste producten bij Picnic.</p><button type="button" className="p73-btn primary" onClick={() => navigate('plan', 'plan')}>Naar mijn voedingsplan</button></div></div>
      </section>
    );
  }

  return (
    <section className="page p73 p75-shopping">
      <header className="p73-title grocery-heading">
        <div>
          <h1>Je boodschappen.</h1>
          <p>{mealPlan.days} dagen op je menu · vanaf {shortDate(mealPlan.startDate)}{plan && planIsCurrent ? ` · ${groups.buy.length} producten` : ''}</p>
        </div>
        <div className="grocery-connection"><span><i className={connected ? 'connected' : ''} />{plan?.source === 'demo' || status?.mode === 'mock' ? 'Voorbeeldlijst' : connected ? 'Verbonden met Picnic' : status ? 'Picnic niet verbonden' : 'Verbinding controleren…'}</span><button type="button" className="p73-btn ghost" onClick={() => navigate('settings', 'picnic')}>Picnic-instellingen <ArrowRight size={14} /></button></div>
      </header>

      {shopping.signedOut ? <Notice tone="warn" title="Niet ingelogd">Log in om producten te zoeken en je mandje te vullen. Je boodschappenlijst hieronder werkt ook zonder account.<br /><SignInLink /></Notice> : null}
      {status?.mode === 'mock' ? <DemoBanner>De server draait in demo-modus. Producten en prijzen zijn voorbeelden; er wordt niets bij Picnic besteld.</DemoBanner> : null}
      {needsDemoChoice && !plan ? <Notice tone="info" title="Picnic nog niet gekoppeld">Koppel je account in Instellingen om echte producten en prijzen te zien, of bekijk eerst een demo.</Notice> : null}
      {status?.connection?.status === 'expired' ? <Notice tone="warn" title="Picnic-sessie verlopen">Log opnieuw in via Instellingen → Picnic.</Notice> : null}
      {error ? <Notice tone="bad" title="Dat lukte niet">{error}</Notice> : null}
      {shopping.statusError ? <Notice tone="warn" title="Picnic is even niet bereikbaar">{shopping.statusError}<br /><button type="button" className="p73-btn ghost" onClick={() => void shopping.refreshStatus()}>Verbinding opnieuw controleren</button></Notice> : null}

      <div className="p73-grid">
        <div className="p73-span-8 p73-stack" style={{ gap: 18 }}>
          <article className="p73-card grocery-list-card" aria-busy={busy === 'prepare' || busy === 'item'}>
            <div className="p73-card-head">
              <div><h2>{plan && planIsCurrent ? 'Klaar om af te vinken' : 'Dit heb je nodig'}</h2><p>{plan && planIsCurrent ? plan.source === 'demo' ? 'Voorbeeldproducten en voorbeeldprijzen.' : `Productprijzen van Picnic · lijst bijgewerkt ${shortDate(plan.updatedAt)}.` : `${requirements.length} ingrediënten${data.pantry.length ? ', je voorraad is al afgetrokken' : ''}.`}</p></div>
              <div className="segmented" aria-label="Optimaliseren voor">
                {(['balanced', 'cheapest'] as const).map((mode) => <button key={mode} type="button" className={(plan?.mode ?? 'balanced') === mode ? 'active' : ''} onClick={() => void shopping.prepare({ mode, demo: plan?.source === 'demo' })} disabled={!plan || busy != null}>{mode === 'balanced' ? 'Beste match' : 'Goedkoopst'}</button>)}
              </div>
            </div>
            {plan?.source === 'demo' && planIsCurrent && status?.mode !== 'mock' ? <div style={{ marginBottom: 12 }}><DemoBanner /></div> : null}

            {!plan || !planIsCurrent ? (
              <>
                <ul className="ingredient-list" style={{ marginBottom: 16 }}>
                  {requirements.map((requirement) => <li key={requirement.ingredientId}><span>{requirement.name}{requirement.staple && data.planningPreferences.staplesAtHome ? <span className="muted"> · basisvoorraad</span> : null}</span><span>{describeQuantity(requirement.netAmount, requirement.unit)}{requirement.pantryAmount > 0 ? ` (van ${describeQuantity(requirement.amount, requirement.unit)})` : ''}</span></li>)}
                </ul>
                <div className="p73-row">
                  {!needsDemoChoice ? <button type="button" className="p73-btn primary" disabled={busy != null || shopping.signedOut || !status} onClick={() => void shopping.prepare()}>{busy === 'prepare' ? <Spinner /> : <Search size={16} />}Zoek boodschappen bij Picnic</button> : (
                    <>
                      <button type="button" className="p73-btn primary" onClick={() => navigate('settings', 'picnic')}>Koppel Picnic</button>
                      <button type="button" className="p73-btn secondary" disabled={busy === 'prepare' || shopping.signedOut} onClick={() => void shopping.prepare({ demo: true })}>{busy === 'prepare' ? <Spinner /> : null}Bekijk demo</button>
                    </>
                  )}
                </div>
                {busy === 'prepare' ? <p className="muted small" style={{ marginTop: 10 }}>Producten zoeken en verpakkingen vergelijken…</p> : null}
              </>
            ) : (
              <div className="shop-items">
                <GroceryChecklist key={checklistScope ?? plan.id} items={groups.buy} shopping={shopping} scope={checklistScope} openProduct={setDetailProduct} />
                {groups.problems.length ? <><h3 style={{ margin: '10px 0 2px' }}>Niet gevonden of niet leverbaar</h3>{groups.problems.map((item) => <ItemRow key={item.ingredientId} item={item} shopping={shopping} openProduct={setDetailProduct} />)}</> : null}
                {groups.skipped.length ? <details><summary className="muted small" style={{ cursor: 'pointer' }}>Niet nodig om te kopen ({groups.skipped.length})</summary><div className="shop-items" style={{ marginTop: 8 }}>{groups.skipped.map((item) => <ItemRow key={item.ingredientId} item={item} shopping={shopping} openProduct={setDetailProduct} />)}</div></details> : null}
                <div className="p73-row"><button type="button" className="p73-btn ghost small" onClick={() => void shopping.prepare({ demo: plan.source === 'demo' })} disabled={busy != null}><RefreshCw size={14} />Opnieuw zoeken</button><span className="muted small">Gezocht op {shortDate(plan.createdAt.slice(0, 10))} om {new Date(plan.createdAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</span></div>
              </div>
            )}
          </article>

          {plan && planIsCurrent && suggestions.length ? (
            <article className="p73-card">
              <div className="p73-card-head"><div><h2>Slimmer combineren</h2><p>Kleine wissels die overgebleven verpakkingen opmaken of de lijst goedkoper maken. Voeding wordt opnieuw doorgerekend.</p></div><Leaf size={20} color="var(--accent)" /></div>
              <div className="p73-stack">
                {suggestions.map((suggestion) => (
                  <div key={suggestion.mealId + suggestion.toRecipeId} className="meal-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                    <div className="meal-row__body">
                      <span className="meal-row__slot">{shortDate(suggestion.date)} · {suggestion.reason}</span>
                      <span className="meal-row__name">{suggestion.fromName} → {suggestion.toName}</span>
                      <span className="meal-row__meta">{suggestion.costDeltaCents <= 0 ? `${euro(-suggestion.costDeltaCents)} goedkoper` : `${euro(suggestion.costDeltaCents)} duurder`} (schatting) · {suggestion.wasteDeltaCents < 0 ? `${euro(-suggestion.wasteDeltaCents)} minder verspilling` : 'gelijke verspilling'} · dag {nlNumber(suggestion.dayKcal)} kcal / {nlNumber(suggestion.dayProtein)} g eiwit</span>
                    </div>
                    <button type="button" className="p73-btn secondary small" onClick={() => applySwap(suggestion)}>Toepassen</button>
                  </div>
                ))}
              </div>
            </article>
          ) : null}
          {swapApplied ? <Notice tone="good" title="Plan aangepast">Werk je boodschappenlijst bij om de nieuwe producten te zoeken.<br /><button type="button" className="p73-btn primary small" style={{ marginTop: 8 }} onClick={() => { setSwapApplied(false); void shopping.prepare({ demo: plan?.source === 'demo' }); }}>Lijst bijwerken</button></Notice> : null}
        </div>

        <aside className="p73-span-4 p73-stack grocery-tools" style={{ gap: 18, alignContent: 'start' }}>
          {plan && planIsCurrent ? (
            <article className="p73-card">
              <h2>Wat je lijst kost</h2>
              <div className="totals-box" style={{ marginTop: 12 }}>
                <div><span>Producten ({plan.totals.packageCount} verpakkingen)</span><span>{euro(plan.totals.costCents)}</span></div>
                <div className="muted"><span>Voor de maaltijden in dit plan</span><span>{euro(plan.totals.consumedCostCents)}</span></div>
                <div className="muted"><span>Blijft over (voorraad/restjes)</span><span>{euro(plan.totals.surplusCostCents)}</span></div>
                {plan.budgetCents != null ? <div className={plan.totals.consumedCostCents > plan.budgetCents ? '' : 'muted'}><span>Maaltijdbudget voor {mealPlan.days} dagen (verbruik)</span><span>{euro(plan.budgetCents)}</span></div> : null}
                <div className="grand"><span>Totaal producten</span><span>{euro(plan.totals.costCents)}</span></div>
              </div>
              {plan.budgetCents != null && plan.totals.consumedCostCents > plan.budgetCents ? <div style={{ marginTop: 10 }}><Notice tone="warn" title="Maaltijdverbruik boven je budget">Het aan deze maaltijden toegerekende verbruik kost meer dan je budget. Kies “Goedkoopst” of pas een wissel toe.</Notice></div> : null}
              {plan.totals.unavailableCount + plan.totals.noMatchCount > 0 ? <p className="muted small" style={{ margin: '10px 0 0' }}>{plan.totals.unavailableCount + plan.totals.noMatchCount} ingrediënt(en) zonder product. Kies een vervanger of koop elders.</p> : null}
              <p className="muted small" style={{ margin: '10px 0 0' }}>Bezorgkosten en statiegeld rekent Picnic in je mandje; je ziet het echte totaal vóór het bestellen.</p>
            </article>
          ) : null}

          {plan && planIsCurrent ? (
            <article className="p73-card grocery-picnic-panel" id="grocery-picnic-panel" tabIndex={-1} aria-label="Picnic-mandje controleren">
              <div className="p73-card-head"><div><h2>Picnic-mandje</h2><p>Eerst zie je precies wat er verandert.</p></div><ShoppingBasket size={20} color="var(--muted)" /></div>
              <label className="switch" style={{ paddingTop: 0 }}><span>Tel wat al in je mandje ligt mee<p>Voorkomt dubbele producten.</p></span><input type="checkbox" checked={shopping.countExistingItems} onChange={(event) => shopping.setCountExistingItems(event.target.checked)} /></label>
              {!preview ? <button type="button" className="p73-btn secondary block" style={{ marginTop: 10 }} disabled={busy != null || shopping.signedOut} onClick={() => void shopping.loadPreview()}>{busy === 'preview' ? <Spinner /> : null}Bekijk wijzigingen</button> : (
                <div className="p73-stack" style={{ marginTop: 10 }}>
                  {preview.diff.operations.length ? (
                    <ul className="diff-list">
                      {preview.diff.operations.map((operation) => {
                        const planned = productsById.get(operation.productId);
                        return <li key={operation.productId} className={operation.action}><span className="shop-row-with-photo"><PlannerImage kind="product" productId={preview.cart.source === 'picnic' ? operation.productId : null} className="shop-thumb-small" category={planned ? getIngredient(planned.item.ingredientId)?.category : undefined} src={productPhotosAllowed && preview.cart.source === 'picnic' ? cartLinesById.get(operation.productId)?.imageUrl ?? planned?.product.imageUrl : null} label={operation.name} />{operation.name}</span><b>{operation.action === 'add' ? `+${operation.count}` : `−${operation.count}`} ({operation.fromCount} → {operation.toCount})</b></li>;
                      })}
                    </ul>
                  ) : <Notice tone="good" title="Je mandje is al up-to-date" />}
                  {preview.diff.alreadyInCart.length ? <p className="muted small" style={{ margin: 0 }}>Al in je mandje en meegeteld: {preview.diff.alreadyInCart.map((item) => `${item.count}× ${item.name}`).join(', ')}.</p> : null}
                  {preview.diff.untouched.length ? <p className="muted small" style={{ margin: 0 }}>{preview.diff.untouched.length} ander(e) product(en) in je mandje blijven onaangeroerd.</p> : null}
                  {preview.diff.operations.some((operation) => operation.action === 'remove') ? <Notice tone="warn" title="Er wordt iets verwijderd">Alleen producten die de app eerder voor dit plan toevoegde. Jouw eigen producten blijven staan.</Notice> : null}
                  <button type="button" className="p73-btn primary block" disabled={busy != null || !preview.diff.operations.length} onClick={() => void shopping.sync()}>{busy === 'sync' ? <Spinner /> : <PackageCheck size={16} />}Vul mijn Picnic-winkelmandje</button>
                </div>
              )}
              {syncResult ? (
                <div style={{ marginTop: 12 }}>
                  {syncResult.status === 'synced' ? <Notice tone="good" title={syncResult.replayed ? 'Al gedaan: niets dubbel toegevoegd' : `Mandje bijgewerkt${plan.source === 'demo' ? ' (demo)' : ''}`}>{syncResult.cart.totalCount} producten · {euro(syncResult.cart.totalCents)} in je {plan.source === 'demo' ? 'demomandje' : 'Picnic-mandje'}.</Notice>
                    : <Notice tone="warn" title="Mandje deels bijgewerkt">{syncResult.failure ?? `${syncResult.mismatches.length} product(en) wijken af. Controleer je mandje.`}</Notice>}
                  {plan.items.some((item) => item.status === 'matched' && item.wasteRisk === 'none' && item.surplusAmount > 0) ? <button type="button" className="p73-btn ghost small" style={{ marginTop: 8 }} onClick={shopping.moveSurplusToPantry}>Houdbare restjes naar mijn voorraad</button> : null}
                </div>
              ) : null}
              {cartProducts.length ? <details className="shop-cart-overview">
                <summary>In je mandje ({cartContents?.totalCount})</summary>
                {shopGroupEntries.map(([id, label]) => {
                  const products = cartProducts.filter((entry) => entry.group === id);
                  return products.length ? <section key={id} className={`shop-section shop-section--${id}`} aria-label={label}><h3>{label}</h3>
                    <ul>{products.map(({ line, category, imageUrl }) => <li key={line.productId}><button className="shop-cart-product" type="button" onClick={() => setDetailProduct({ productId: cartContents?.source === 'picnic' ? line.productId : null, name: line.name, category, imageUrl, quantity: line.unitQuantity, priceCents: line.priceCents, unavailable: line.isUnavailable, nutrition: productsById.get(line.productId)?.item.nutritionPer100 })}><PlannerImage kind="product" productId={cartContents?.source === 'picnic' ? line.productId : null} className="shop-thumb-small" category={category} src={imageUrl} label={line.name} /><span>{line.name}</span><b>{line.count}×</b></button></li>)}</ul>
                  </section> : null;
                })}
              </details> : null}
            </article>
          ) : null}

          {plan && planIsCurrent && plan.cartSyncedAt ? (
            <article className="p73-card" id="grocery-delivery-panel" tabIndex={-1} aria-label="Bezorgmoment kiezen">
              <div className="p73-card-head"><div><h2>Bezorgmoment</h2><p>{plan.source === 'demo' ? 'Voorbeeldtijdvakken; er wordt geen bezorging gereserveerd.' : 'Beschikbare bezorgmomenten bij Picnic.'}</p></div><CalendarClock size={20} color="var(--muted)" /></div>
              {!slots ? <button type="button" className="p73-btn secondary block" disabled={busy != null} onClick={() => void shopping.loadSlots()}>{busy === 'slots' ? <Spinner /> : null}Toon bezorgmomenten</button> : (
                <div className="slot-grid">
                  {slots.slice(0, 12).map((slot) => {
                    const slotTime = timeWindow(slot.windowStart, slot.windowEnd);
                    return <button key={slot.slotId} type="button" disabled={!slot.isAvailable || busy != null} className={slot.isSelected ? 'selected' : ''} onClick={() => void shopping.chooseSlot(slot.slotId)}><strong>{slotTime.day}</strong><small>{slotTime.time}{!slot.isAvailable ? ' · vol' : ''}</small></button>;
                  })}
                  {!slots.length ? <p className="muted">Geen bezorgmomenten beschikbaar.</p> : null}
                </div>
              )}
            </article>
          ) : null}

          {plan && planIsCurrent && plan.cartSyncedAt ? (
            <article className="p73-card" id="grocery-order-panel" tabIndex={-1} aria-label="Bestelling afronden">
              <div className="p73-card-head"><div><h2>Bestellen</h2><p>{checkoutAvailable ? 'Direct bestellen staat aan.' : 'Rond je bestelling af in de Picnic-app.'}</p></div><ShieldCheck size={20} color="var(--muted)" /></div>
              {attempt?.status === 'confirmed' ? <Notice tone="good" title="Bestelling bevestigd door Picnic">Bestelnummer {attempt.orderId}. Je vindt de bestelling ook in de Picnic-app.</Notice>
                : attempt && (attempt.status === 'payment_pending' || attempt.status === 'confirming') ? <Notice tone="info" title="Wacht op betaling">Rond de betaling af bij je bank. Daarna bevestigt de app de bestelling bij Picnic.<br /><button type="button" className="p73-btn secondary small" style={{ marginTop: 8 }} onClick={() => void shopping.pollAttempt(attempt.attemptId)}>Status controleren</button> <button type="button" className="p73-btn ghost small" style={{ marginTop: 8 }} onClick={() => void shopping.cancelAttempt(attempt.attemptId)}>Annuleren</button></Notice>
                : attempt && ['failed', 'cancelled', 'price_changed'].includes(attempt.status) ? <Notice tone="warn" title={attempt.status === 'price_changed' ? 'Prijs gewijzigd: er is niets besteld' : attempt.status === 'cancelled' ? 'Bestelling geannuleerd' : 'Bestellen is niet gelukt'}>Controleer je mandje en probeer het opnieuw, of rond af in de Picnic-app.</Notice> : null}
              {checkoutAvailable && attempt?.status !== 'confirmed' ? (
                <div className="p73-stack" style={{ marginTop: 10 }}>
                  <div className="totals-box">
                    <div><span>Totaal volgens Picnic</span><span>{cartTotal != null ? euro(cartTotal) : '—'}</span></div>
                    <div className="muted"><span>Bezorgmoment</span><span>{selectedSlot ? `${timeWindow(selectedSlot.windowStart, selectedSlot.windowEnd).day} ${timeWindow(selectedSlot.windowStart, selectedSlot.windowEnd).time}` : 'nog niet gekozen'}</span></div>
                  </div>
                  <label className="switch"><span>Ik heb het overzicht gecontroleerd<p>Je betaalt via je eigen bank. Zonder jouw akkoord bij de bank wordt er niets besteld.</p></span><input type="checkbox" checked={confirmChecked} onChange={(event) => setConfirmChecked(event.target.checked)} /></label>
                  <button type="button" className="p73-btn primary block" disabled={!confirmChecked || !selectedSlot || cartTotal == null || busy != null} onClick={async () => {
                    const redirect = await shopping.startCheckout(cartTotal ?? 0);
                    if (redirect) window.location.assign(redirect);
                  }}>{busy === 'checkout' ? <Spinner /> : <Wallet size={16} />}Bestelling goedkeuren</button>
                </div>
              ) : null}
              {!checkoutAvailable ? (
                <div className="p73-stack" style={{ marginTop: 10 }}>
                  {plan.source === 'demo' ? <Notice tone="info" title="Demo">In demo-modus wordt er nooit besteld.</Notice> : null}
                  <a className="p73-btn primary block" href={PICNIC_APP_URL} target="_blank" rel="noreferrer" onClick={shopping.markHandoff}><ExternalLink size={16} />Rond af in de Picnic-app</a>
                  <p className="muted small" style={{ margin: 0 }}>{plan.source === 'demo' ? <>Dit is een voorbeeldmandje, niet je echte Picnic-mandje. De link opent Picnic; je voorbeeldproducten worden daar niet toegevoegd.</> : <>Je mandje is bijgewerkt in je Picnic-account. Dit is nog <strong>geen</strong> bestelling. Je bestelt pas als je in de Picnic-app afrekent.</>}</p>
                  {live && connected ? <button type="button" className="p73-btn ghost small" onClick={() => navigate('settings', 'picnic')}>Picnic-voorkeuren <ArrowRight size={13} /></button> : null}
                </div>
              ) : null}
            </article>
          ) : null}

          {!plan || !planIsCurrent ? (
            <article className="p73-card">
              <h2>Zo werkt het</h2>
              <ol className="steps" style={{ color: 'var(--muted)' }}>
                <li>De app zoekt per ingrediënt echte producten en prijzen.</li>
                <li>Verpakkingen worden slim gecombineerd: 450 g kip = één pak van 500 g.</li>
                <li>Je ziet precies wat er in je mandje verandert; niets gaat er dubbel in.</li>
                <li>Je kiest een bezorgmoment en keurt de bestelling zelf goed.</li>
              </ol>
              <div className="p73-row" style={{ marginTop: 8 }}><PiggyBank size={16} color="var(--muted)" /><span className="muted small">Budget: {data.planningPreferences.weeklyGroceryBudgetEur ? `${euro(data.planningPreferences.weeklyGroceryBudgetEur * 100)} per week` : 'geen'}</span></div>
            </article>
          ) : null}
        </aside>
      </div>
      <div className="grocery-mobile-action" aria-label="Volgende boodschappenstap">
        <div><span>{plan && planIsCurrent ? plan.source === 'demo' ? cartReviewed && cartTotal != null ? 'Voorbeeldmandje' : 'Voorbeeldprijs producten' : cartReviewed && cartTotal != null ? 'Volgens je Picnic-mandje' : 'Producten op je lijst' : 'Voor je maaltijdplan'}</span><strong>{plan && planIsCurrent ? euro(cartReviewed && cartTotal != null ? cartTotal : plan.totals.costCents) : `${mealPlan.days} dagen`}</strong></div>
        {shopping.signedOut ? <SignInLink /> : needsDemoChoice && !plan ? <button type="button" className="p73-btn primary" onClick={() => navigate('settings', 'picnic')}>Koppel Picnic</button>
          : !plan || !planIsCurrent || swapApplied ? <button type="button" className="p73-btn primary" disabled={busy != null || !status} onClick={() => { setSwapApplied(false); void shopping.prepare({ demo: plan?.source === 'demo' }); }}>{busy === 'prepare' ? <Spinner /> : <Search size={16} />}Lijst bijwerken</button>
          : cartReviewed && !checkoutAvailable ? <a className="p73-btn primary" href={PICNIC_APP_URL} target="_blank" rel="noreferrer" onClick={shopping.markHandoff}><ExternalLink size={16} />Open Picnic</a>
          : cartReviewed && !selectedSlot && plan.cartSyncedAt ? <button type="button" className="p73-btn primary" disabled={busy != null} onClick={() => { showPanel('grocery-delivery-panel'); if (!slots) void shopping.loadSlots(); }}>Kies bezorgmoment</button>
          : cartReviewed ? <button type="button" className="p73-btn primary" onClick={() => showPanel(plan.cartSyncedAt ? 'grocery-order-panel' : 'grocery-picnic-panel')}>Naar je bestelling</button>
          : <button type="button" className="p73-btn primary" disabled={busy != null} onClick={() => { showPanel('grocery-picnic-panel'); if (!preview) void shopping.loadPreview(); }}>{busy === 'preview' || busy === 'sync' ? <Spinner /> : <ShoppingBasket size={16} />}{preview ? 'Bekijk wijzigingen' : 'Controleer mandje'}</button>}
        {error ? <p className="grocery-action-error">{error}</p> : null}
      </div>
      {detailProduct ? <ProductDialog product={detailProduct} close={() => setDetailProduct(null)} /> : null}
    </section>
  );
}
