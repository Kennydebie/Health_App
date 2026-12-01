import { getIngredient } from '../../src/data/project73/ingredients';
import { safePicnicImageUrl } from '../../src/lib/project73/plannerImages';
import { budgetCategory } from '../../src/lib/foodPlanner/budget';
import { conflictingAllergens, finalizeItem, isAcceptableProduct, shoppingTotals } from '../../src/lib/project73/grocery';
import { packageCoverage, parsePackageSize } from '../../src/lib/project73/units';
import type { ProductCandidate, ProductDetails, ShoppingItem, ShoppingPlan } from '../../src/types/shopping';
import type { CulinaryProductView } from '../../src/types/culinary';
import { readUserData, type D1Database, type D1PreparedStatement } from '../dataStore';
import type { PicnicAdapter } from './picnicAdapter';

type ObservationOrigin = 'ingredient_match' | 'catalogue_exploration' | 'pre_cart_check';
interface ObservationOptions { ingredientId?: string; origin: ObservationOrigin; observedAt?: string; requiredProductIds?: string[] }
export interface ProductKnowledge {
  product: ProductCandidate | null;
  details: ProductDetails | null;
  ingredientIds: string[];
  queries: string[];
  verifiedAt: string | null;
  detailsAt: string | null;
  origin: ObservationOrigin;
  alternatives: Array<{ productId: string; name: string; priceCents: number | null; packageSize: string | null }>;
}

const schemaReady = new WeakSet<object>();
/** Local previews use the same schema; Sites applies 0006 before publishing production. */
export async function ensureCulinaryProductsSchema(db: D1Database) {
  if (schemaReady.has(db as object)) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS project73_culinary_products (user_id TEXT NOT NULL, product_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, category TEXT, price_cents INTEGER, unavailable INTEGER, package_size TEXT, promo_label TEXT, verified_at TEXT, payload TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, product_id))`,
    `CREATE INDEX IF NOT EXISTS idx_project73_culinary_products_name ON project73_culinary_products (user_id, normalized_name)`,
    `CREATE INDEX IF NOT EXISTS idx_project73_culinary_products_verified ON project73_culinary_products (user_id, verified_at DESC)`,
    `CREATE TABLE IF NOT EXISTS project73_culinary_product_links (user_id TEXT NOT NULL, ingredient_id TEXT NOT NULL, product_id TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, ingredient_id, product_id))`,
    `CREATE TABLE IF NOT EXISTS project73_culinary_product_observations (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, product_id TEXT NOT NULL, ingredient_id TEXT, kind TEXT NOT NULL, query TEXT, observed_at TEXT NOT NULL, payload TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_project73_culinary_observations_product ON project73_culinary_product_observations (user_id, product_id, observed_at DESC)`,
  ];
  await writeBatch(db, statements.map((statement) => db.prepare(statement)));
  schemaReady.add(db as object);
}

function normalized(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function mealKitName(name: string) { return /verspakket|maaltijdpakket/i.test(name); }
function readyMealName(name: string) { return /kant[- ]?en[- ]?kla(?:ar|re)|stoommaaltijd|verse maaltijd|maaltijdsalade|opwarmmaaltijd|ready meal/i.test(name); }
function observedCategory(data: ProductKnowledge) {
  return data.ingredientIds.map(getIngredient).find(Boolean)?.category
    ?? (data.product && mealKitName(data.product.name) ? 'Maaltijdpakket' : data.product && readyMealName(data.product.name) ? 'Kant-en-klare maaltijd' : null);
}

async function knowledge(db: D1Database, userId: string, productId: string): Promise<ProductKnowledge | null> {
  const row = await db.prepare('SELECT payload FROM project73_culinary_products WHERE user_id = ? AND product_id = ?').bind(userId, productId).first<{ payload: string }>();
  if (!row) return null;
  try { return JSON.parse(row.payload) as ProductKnowledge; } catch { return null; }
}

async function writeBatch(db: D1Database, statements: D1PreparedStatement[]) {
  const native = db as D1Database & { batch?: (statements: D1PreparedStatement[]) => Promise<unknown> };
  for (let offset = 0; offset < statements.length; offset += 80) {
    const chunk = statements.slice(offset, offset + 80);
    if (native.batch) await native.batch(chunk);
    else for (const statement of chunk) await statement.run();
  }
}

function observation(db: D1Database, userId: string, productId: string, kind: string, query: string | null, payload: unknown, options: ObservationOptions) {
  return db.prepare('INSERT INTO project73_culinary_product_observations (id, user_id, product_id, ingredient_id, kind, query, observed_at, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, productId, options.ingredientId ?? null, kind, query, options.observedAt ?? new Date().toISOString(), JSON.stringify(payload));
}

function knowledgeWrites(db: D1Database, userId: string, productId: string, data: ProductKnowledge): D1PreparedStatement[] {
  const product = data.product;
  const statements = [db.prepare(`INSERT INTO project73_culinary_products (user_id, product_id, name, normalized_name, category, price_cents, unavailable, package_size, promo_label, verified_at, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, product_id) DO UPDATE SET name = excluded.name, normalized_name = excluded.normalized_name, category = excluded.category, price_cents = excluded.price_cents, unavailable = excluded.unavailable, package_size = excluded.package_size, promo_label = excluded.promo_label, verified_at = excluded.verified_at, payload = excluded.payload, updated_at = excluded.updated_at`)
    .bind(userId, productId, product?.name ?? productId, normalized(product?.name ?? productId), observedCategory(data), product?.priceCents ?? null, product ? Number(product.isUnavailable) : null, product?.unitQuantity ?? null, product?.promoLabel ?? null, data.verifiedAt, JSON.stringify(data), new Date().toISOString())];
  for (const id of data.ingredientIds) statements.push(db.prepare(`INSERT INTO project73_culinary_product_links (user_id, ingredient_id, product_id, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, ingredient_id, product_id) DO UPDATE SET updated_at = excluded.updated_at`).bind(userId, id, productId, data.verifiedAt ?? new Date().toISOString()));
  return statements;
}

function emptyKnowledge(origin: ObservationOrigin): ProductKnowledge { return { product: null, details: null, ingredientIds: [], queries: [], verifiedAt: null, detailsAt: null, origin, alternatives: [] }; }

/** Catalogue observations are user-scoped and are never treated as a fresh cart quotation. */
export async function recordProductSearch(db: D1Database, userId: string, query: string, products: ProductCandidate[], options: ObservationOptions) {
  await ensureCulinaryProductsSchema(db);
  const at = options.observedAt ?? new Date().toISOString();
  const ingredient = options.ingredientId ? getIngredient(options.ingredientId) : undefined;
  const required = new Set(options.requiredProductIds ?? []);
  const live = products.filter((product) => product.source === 'picnic').sort((a, b) => Number(required.has(b.productId)) - Number(required.has(a.productId))).slice(0, 8);
  if (!live.length) return;
  const rows = await db.prepare(`SELECT product_id, payload FROM project73_culinary_products WHERE user_id = ? AND product_id IN (${live.map(() => '?').join(',')})`).bind(userId, ...live.map((product) => product.productId)).all<{ product_id: string; payload: string }>();
  const existing = new Map(rows.results.map((row) => [row.product_id, JSON.parse(row.payload) as ProductKnowledge]));
  const statements: D1PreparedStatement[] = [];
  for (const product of live) {
    const current = existing.get(product.productId) ?? emptyKnowledge(options.origin);
    const fits = ingredient && isAcceptableProduct(ingredient, product);
    const ingredientIds = [...new Set([...current.ingredientIds, ...(fits ? [ingredient.id] : [])])];
    const peers = fits ? live.filter((item) => item.productId !== product.productId && isAcceptableProduct(ingredient, item)).slice(0, 6).map((item) => ({ productId: item.productId, name: item.name, priceCents: item.priceCents, packageSize: item.unitQuantity })) : [];
    const next: ProductKnowledge = { ...current, product, ingredientIds, queries: [...new Set([...current.queries, query.slice(0, 160)])].slice(-12), verifiedAt: at, origin: options.origin, alternatives: peers };
    const justObserved = current.verifiedAt && Date.parse(at) - Date.parse(current.verifiedAt) >= 0 && Date.parse(at) - Date.parse(current.verifiedAt) < 60_000;
    if (justObserved && current.origin === options.origin
      && JSON.stringify({ ...current.product, imageMetadata: undefined }) === JSON.stringify({ ...product, imageMetadata: undefined })
      && JSON.stringify(current.ingredientIds) === JSON.stringify(ingredientIds) && current.queries.includes(query.slice(0, 160))) continue;
    statements.push(...knowledgeWrites(db, userId, product.productId, next));
    statements.push(observation(db, userId, product.productId, 'search', query.slice(0, 160), { origin: options.origin, product, package: parsePackageSize(product.unitQuantity), alternatives: peers }, { ...options, observedAt: at }));
  }
  // Keep a useful audit trail without letting hourly exploration grow forever.
  if (statements.length) {
    statements.push(db.prepare('DELETE FROM project73_culinary_product_observations WHERE user_id = ? AND id NOT IN (SELECT id FROM project73_culinary_product_observations WHERE user_id = ? ORDER BY observed_at DESC LIMIT 2000)').bind(userId, userId));
    await writeBatch(db, statements);
  }
}

export async function recordProductDetails(db: D1Database, userId: string, details: ProductDetails, options: ObservationOptions = { origin: 'ingredient_match' }) {
  if (details.source !== 'picnic') return;
  await ensureCulinaryProductsSchema(db);
  const current = await knowledge(db, userId, details.productId) ?? emptyKnowledge(options.origin);
  const at = options.observedAt ?? details.retrievedAt;
  const justObserved = current.detailsAt && Date.parse(at) - Date.parse(current.detailsAt) >= 0 && Date.parse(at) - Date.parse(current.detailsAt) < 60_000;
  if (justObserved && current.details && JSON.stringify({ ...current.details, retrievedAt: '' }) === JSON.stringify({ ...details, retrievedAt: '' }) && (!options.ingredientId || current.ingredientIds.includes(options.ingredientId))) return;
  const next = { ...current, details, detailsAt: options.observedAt ?? details.retrievedAt, ingredientIds: [...new Set([...current.ingredientIds, ...(options.ingredientId ? [options.ingredientId] : [])])] };
  await writeBatch(db, [...knowledgeWrites(db, userId, details.productId, next), observation(db, userId, details.productId, 'details', null, { origin: options.origin, details }, options)]);
}

export async function readCulinaryProducts(db: D1Database, userId: string, options: { ingredientId?: string; query?: string; limit?: number } = {}): Promise<ProductKnowledge[]> {
  await ensureCulinaryProductsSchema(db);
  const limit = Math.max(1, Math.min(100, options.limit ?? 30));
  const rows = options.ingredientId
    ? await db.prepare('SELECT p.payload FROM project73_culinary_products p INNER JOIN project73_culinary_product_links l ON l.user_id = p.user_id AND l.product_id = p.product_id WHERE p.user_id = ? AND l.ingredient_id = ? ORDER BY p.verified_at DESC LIMIT ?').bind(userId, options.ingredientId, limit).all<{ payload: string }>()
    : await db.prepare('SELECT payload FROM project73_culinary_products WHERE user_id = ? AND normalized_name LIKE ? ORDER BY verified_at DESC LIMIT ?').bind(userId, `%${normalized(options.query ?? '')}%`, limit).all<{ payload: string }>();
  return rows.results.map((row) => JSON.parse(row.payload) as ProductKnowledge);
}

/** Recent, item-matched catalogue observations can estimate unpublished recipes' portion costs. */
export async function readCulinaryUnitPrices(db: D1Database, userId: string, since: string) {
  await ensureCulinaryProductsSchema(db);
  const rows = await db.prepare(`SELECT ingredient_id, payload, verified_at FROM (
    SELECT l.ingredient_id, p.payload, p.verified_at,
      ROW_NUMBER() OVER (PARTITION BY l.ingredient_id ORDER BY p.verified_at DESC, p.price_cents ASC) AS recent
    FROM project73_culinary_product_links l JOIN project73_culinary_products p
      ON p.user_id = l.user_id AND p.product_id = l.product_id
    WHERE l.user_id = ? AND p.verified_at >= ? AND p.unavailable = 0 AND p.price_cents > 0
    ) WHERE recent <= 4`).bind(userId, since).all<{ ingredient_id: string; payload: string; verified_at: string }>();
  const quotes = new Map<string, { centsPerUnit: number; at: string }>();
  for (const row of rows.results) {
    const ingredient = getIngredient(row.ingredient_id);
    const product = (JSON.parse(row.payload) as ProductKnowledge).product;
    if (!ingredient || !product || !isAcceptableProduct(ingredient, product)) continue;
    const size = parsePackageSize(product.unitQuantity);
    const units = size && packageCoverage(size, ingredient);
    if (!units || units <= 0) continue;
    const centsPerUnit = product.priceCents / units;
    const best = quotes.get(row.ingredient_id);
    if (!best || centsPerUnit < best.centsPerUnit) quotes.set(row.ingredient_id, { centsPerUnit, at: row.verified_at });
  }
  return quotes;
}

export async function exploreCulinaryProducts(db: D1Database, userId: string, adapter: PicnicAdapter, queries: string[], maxQueries = 8) {
  if (adapter.source !== 'picnic') return { queries: 0, products: 0 };
  const unique = [...new Set(queries.map((query) => query.trim()).filter(Boolean))].slice(0, Math.max(0, Math.min(12, maxQueries)));
  const ids = new Set<string>();
  for (const query of unique) {
    const products = await adapter.search(query.slice(0, 120));
    await recordProductSearch(db, userId, query, products, { origin: 'catalogue_exploration' });
    for (const product of products.filter((item) => item.source === 'picnic').slice(0, 8)) ids.add(product.productId);
    for (const product of products.filter((item) => !item.isUnavailable).slice(0, 2)) {
      const details = await adapter.productDetails(product.productId);
      if (details) await recordProductDetails(db, userId, details, { origin: 'catalogue_exploration' });
    }
  }
  return { queries: unique.length, products: ids.size };
}

export async function getCulinaryProductSummary(db: D1Database, userId: string, imagesAllowed = false): Promise<{ productCount: number; products: CulinaryProductView[] }> {
  await ensureCulinaryProductsSchema(db);
  const count = await db.prepare('SELECT COUNT(*) AS count FROM project73_culinary_products WHERE user_id = ?').bind(userId).first<{ count: number }>();
  const products = (await readCulinaryProducts(db, userId, { limit: 30 })).filter((item) => item.product).map((item): CulinaryProductView => {
    const product = item.product!;
    const imageUrl = imagesAllowed ? safePicnicImageUrl(product.imageUrl) : null;
    const at = item.verifiedAt ?? new Date().toISOString();
    const kit = mealKitName(product.name);
    const ready = !kit && readyMealName(product.name);
    const season = product.promoLabel && /seizoen|seizoens/i.test(product.promoLabel) ? product.promoLabel : null;
    const unusual = /\b(harissa|zaatar|za'atar|sumak|sumac|ras.el.hanout|dragon|tahin|tahini|miso|gochujang|saffraan|granaatappelmelasse|dukkah|chipotle)\b/i.test(product.name);
    return { productId: product.productId, name: product.name, category: observedCategory(item), priceCents: product.priceCents, packageSize: product.unitQuantity, verifiedAt: item.verifiedAt, promoLabel: product.promoLabel, unavailable: product.isUnavailable, alternatives: item.alternatives, nutrition: item.details?.nutritionPer100 ?? null, seasonal: season ? { value: true, evidence: season, observedAt: at } : null, special: unusual ? { value: true, evidence: product.name, observedAt: at } : null, readyMeal: ready ? { value: true, evidence: product.name, observedAt: at } : null, mealKit: kit ? { value: true, evidence: product.name, observedAt: at } : null, imageUrl, imageMetadata: imageUrl ? product.imageMetadata ?? (item.verifiedAt ? { source: 'picnic', size: 'small', observedAt: item.verifiedAt } : null) : null };
  });
  return { productCount: count?.count ?? 0, products };
}

/** Only full account-data deletion calls this; disconnecting Picnic preserves culinary memory. */
export async function deleteCulinaryProductData(db: D1Database, userId: string) {
  await ensureCulinaryProductsSchema(db);
  await writeBatch(db, ['project73_culinary_product_observations', 'project73_culinary_product_links', 'project73_culinary_products'].map((table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId)));
}

export interface FreshCartQuote { plan: ShoppingPlan; changed: boolean; blocked: boolean; reasons: string[] }

/** A live, uncached quotation of the intended products; never substitutes another product. */
export async function verifyFreshCartProducts(db: D1Database, userId: string, plan: ShoppingPlan, adapter: PicnicAdapter): Promise<FreshCartQuote> {
  if (adapter.source !== 'picnic') return { plan, changed: false, blocked: false, reasons: [] };
  const requestedIds = new Set(plan.items.filter((item) => item.status === 'matched').flatMap((item) => item.lines.map((line) => line.product.productId)));
  if (requestedIds.size > 48) return { plan, changed: false, blocked: true, reasons: ['Deze lijst bevat te veel verschillende producten voor één veilige live prijscontrole. Splits de lijst.'] };
  const snapshot = await readUserData(db, userId);
  const allergens = snapshot.data?.planningPreferences.allergens ?? [];
  const reasons: string[] = [];
  let changed = false;
  const items: ShoppingItem[] = [];
  const searchResults = new Map<string, ProductCandidate[]>();
  const detailResults = new Map<string, ProductDetails | null>();
  for (const item of plan.items) {
    if (item.status !== 'matched') {
      if (['unavailable', 'no_match', 'search_failed'].includes(item.status)) reasons.push(`${item.name}: nog geen leverbaar, geprijsd product.`);
      items.push(item); continue;
    }
    const ingredient = getIngredient(item.ingredientId);
    if (!ingredient) { reasons.push(`${item.name}: onbekend ingrediënt.`); items.push(item); continue; }
    const wanted = new Set(item.lines.map((line) => line.product.productId));
    const fresh = new Map<string, ProductCandidate>();
    const queries = [...new Set([...ingredient.searchTerms.slice(0, 2), ...item.lines.map((line) => line.product.name)])].slice(0, 3);
    for (const query of queries) {
      let results = searchResults.get(query);
      if (!results) {
        if (searchResults.size >= 64) { reasons.push('De begrensde live prijscontrole is bereikt; je mandje blijft ongewijzigd.'); break; }
        results = await adapter.search(query);
        searchResults.set(query, results);
      }
      await recordProductSearch(db, userId, query, results, { ingredientId: item.ingredientId, origin: 'pre_cart_check', requiredProductIds: [...wanted] });
      for (const product of results) if (wanted.has(product.productId)) fresh.set(product.productId, product);
      if ([...wanted].every((id) => fresh.has(id))) break;
    }
    const lines: ShoppingItem['lines'] = [];
    for (const line of item.lines) {
      const product = fresh.get(line.product.productId);
      if (!product || product.source !== 'picnic' || product.isUnavailable || !Number.isFinite(product.priceCents) || product.priceCents <= 0 || !isAcceptableProduct(ingredient, product)) { reasons.push(`${item.name}: actuele prijs of beschikbaarheid kon niet worden bevestigd.`); continue; }
      const size = parsePackageSize(product.unitQuantity);
      const coverage = size ? packageCoverage(size, ingredient) : null;
      if (!coverage || Math.abs(coverage - line.coverage) > 0.001 || line.count > product.maxCount) { reasons.push(`${item.name}: verpakking of maximaal aantal is gewijzigd; controleer de hoeveelheid.`); continue; }
      let details = detailResults.get(product.productId);
      if (details === undefined) { details = await adapter.productDetails(product.productId); detailResults.set(product.productId, details); }
      if (details) await recordProductDetails(db, userId, details, { ingredientId: item.ingredientId, origin: 'pre_cart_check' });
      if (allergens.length && (!details || conflictingAllergens({ allergensContains: [...details.allergensContains, ...details.allergensMayContain] }, allergens).length)) { reasons.push(`${item.name}: het actuele etiket past niet bij je allergieën of ontbreekt.`); continue; }
      if (product.priceCents !== line.product.priceCents || product.unitQuantity !== line.product.unitQuantity || product.isUnavailable !== line.product.isUnavailable) changed = true;
      lines.push({ ...line, product, coverage });
    }
    items.push(lines.length === item.lines.length ? finalizeItem(item, lines, ingredient) : item);
  }
  const totals = shoppingTotals(items);
  const foodDrink = items.filter((item) => item.status === 'matched' && budgetCategory(item.ingredientId, getIngredient) !== 'household').reduce((sum, item) => sum + item.costCents, 0);
  const ceiling = plan.culinaryPremium?.maxFoodDrinkCents ?? plan.budgetCents;
  if (ceiling != null && foodDrink > ceiling) reasons.push('De actuele verpakkingsprijzen overschrijden het afgesproken budget. Er is niets aan je mandje gewijzigd.');
  return { plan: changed ? { ...plan, items, totals, version: plan.version + 1, updatedAt: new Date().toISOString() } : plan, changed, blocked: reasons.length > 0, reasons: [...new Set(reasons)] };
}
