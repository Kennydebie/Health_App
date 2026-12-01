import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSeedData } from '../../data/seed';
import type { AppController } from '../../state/useAppData';
import type { ShoppingController } from '../../state/useShopping';
import type { MealPlan } from '../../types/project73';
import type { ShoppingItem, ShoppingPlan } from '../../types/shopping';
import { ShoppingPage } from './ShoppingPage';

const mealPlan: MealPlan = { id: 'meals', startDate: '2026-12-02', days: 3, createdAt: '2026-12-02', updatedAt: '2026-12-02', generator: 'deterministic', seed: 1, targets: { kcal: 1850, protein: 150 }, status: 'active', meals: [] };
const item: ShoppingItem = {
  ingredientId: 'broccoli', name: 'Broccoli', unit: 'g', neededAmount: 400, pantryAmount: 0, netAmount: 400,
  status: 'matched', lines: [{ count: 1, coverage: 500, product: { productId: 'sku-broccoli', name: 'Broccoli', brand: 'Picnic', unitQuantity: '500 gram', priceCents: 300, originalPriceCents: null, unitPriceText: null, imageUrl: null, isUnavailable: false, maxCount: 20, boughtBefore: false, promoLabel: null, source: 'picnic' } }],
  alternatives: [], purchasedAmount: 500, surplusAmount: 100, costCents: 300, consumedCostCents: 240, wasteRisk: 'none', manual: false, nutritionVerified: false, meals: [],
};

function render(accountId = 'account-one', planId = 'shopping-one', overrides: Partial<ShoppingController> = {}) {
  const data = createSeedData(); data.mealPlans = [mealPlan];
  const plan: ShoppingPlan = { id: planId, mealPlanId: mealPlan.id, createdAt: '2026-12-02', updatedAt: '2026-12-02', source: 'picnic', version: 1, mode: 'balanced', budgetCents: 6000, items: [item], totals: { costCents: 300, consumedCostCents: 240, surplusCostCents: 60, itemCount: 1, packageCount: 1, unavailableCount: 0, noMatchCount: 0 }, cartApplied: {}, cartSyncedAt: null };
  const shopping = { plan, mealPlan, requirements: [], status: { mode: 'live', countryCode: 'NL', encryptionConfigured: true, connection: { status: 'connected', connectedAt: null, lastCheckedAt: null }, checkout: { serverEnabled: false, userEnabled: false, available: false } }, signedOut: false, busy: null, error: null, statusError: null, preview: null, syncResult: null, slots: null, attempt: null, countExistingItems: true, prepare: vi.fn(), updateItem: vi.fn(), loadPreview: vi.fn(), sync: vi.fn(), markHandoff: vi.fn(), ...overrides } as unknown as ShoppingController;
  const controller = { data, account: { id: accountId, email: null }, apply: vi.fn() } as unknown as AppController;
  return renderToStaticMarkup(createElement(ShoppingPage, { controller, shopping, navigate: vi.fn(), intent: '', clearIntent: vi.fn(), checkoutReturn: null, clearCheckoutReturn: vi.fn() }));
}

const storageKey = 'project75:grocery-checklist:v1:account-one:shopping-one';
const checkedItem = JSON.stringify(['broccoli', [['sku-broccoli', 1]]]);
function localStore() {
  const getItem = vi.fn((key: string) => key === storageKey ? JSON.stringify([checkedItem]) : null);
  vi.stubGlobal('window', { localStorage: { getItem, setItem: vi.fn() }, location: { pathname: '/', search: '' } });
  return getItem;
}
afterEach(() => vi.unstubAllGlobals());

describe('device-local grocery checklist', () => {
  it('restores the account and plan checklist, with a completed category that can be reopened', () => {
    localStore();
    const markup = render();
    expect(markup).toContain('aria-checked="true"');
    expect(markup).toContain('1 van 1 afgevinkt');
    expect(markup).toContain('Afgevinkt · bekijken');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('Groente &amp; fruit');
    expect(markup).toContain('Je mandje en bestelling staan daar los van.');
  });

  it('does not restore another account or plan’s checks', () => {
    localStore();
    expect(render('account-two')).toContain('aria-checked="false"');
    expect(render('account-one', 'shopping-two')).toContain('aria-checked="false"');
  });

  it('does not reuse checkmarks after the selected SKU or purchase quantity changes', () => {
    localStore();
    const changed = { ...item, lines: [{ ...item.lines[0], count: 2 }] };
    const plan = { id: 'shopping-one', mealPlanId: mealPlan.id, items: [changed], source: 'picnic', version: 2, mode: 'balanced', totals: { costCents: 600, consumedCostCents: 240, surplusCostCents: 360 }, createdAt: '2026-12-02', updatedAt: '2026-12-02', cartApplied: {}, cartSyncedAt: null } as ShoppingPlan;
    expect(render('account-one', 'shopping-one', { plan })).toContain('aria-checked="false"');
  });

  it('keeps signed-out lists in session memory and does not read stored account checks', () => {
    const getItem = localStore();
    const markup = render('account-one', 'shopping-one', { signedOut: true });
    expect(getItem).not.toHaveBeenCalled();
    expect(markup).toContain('Voor deze sessie');
    expect(markup).toContain('aria-checked="false"');
  });

  it('keeps the list usable when browser storage is unavailable', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('blocked'); } } });
    expect(render()).toContain('Voor deze sessie');
  });

  it('keeps the list quote, meal allocation and Picnic action distinct', () => {
    const markup = render();
    expect(markup).toContain('Voor de maaltijden in dit plan');
    expect(markup).toContain('Productprijzen van Picnic');
    expect(markup).toContain('Controleer mandje');
    expect(markup).not.toContain('Bestelling bevestigd door Picnic');
  });
});
