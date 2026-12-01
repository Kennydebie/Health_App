import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { migrateAppData } from '../../src/lib/appDataMigration';
import { recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { Recipe } from '../../src/types/project73';
import { readUserData, writeUserData } from '../dataStore';
import { deleteCulinaryRecipeData } from './culinaryRecipes';
import { resetRateLimits } from './http';
import { handlePlanner } from './plannerRoutes';
import { ensureCulinaryImageSchema, readExactRecipeImage, saveExactRecipeImage } from './recipeImages';
import { createSqliteD1 } from './testing/sqliteD1';

const origin = 'https://project75.example';
const user = 'image-test-user';
const planId = 'image-test-plan';
const importUrl = `${origin}/api/planner/culinary/images/import?plan=${planId}`;
const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217]);
const recipe: Recipe = { id: 'image-test-dinner', name: 'Kwark & fruit <test>', slots: ['dinner'], prepMinutes: 5, totalMinutes: 5, method: 'no_cook',
  ingredients: [{ ingredientId: 'skyr', amount: 200 }], steps: ['Doe de skyr in een kom.'], batchFriendly: false, tags: [], source: 'custom' };
const snack: Recipe = { ...recipe, id: 'image-test-snack', slots: ['snack'], ingredients: [{ ingredientId: 'skyr', amount: 100 }] };
const outside: Recipe = { ...recipe, id: 'image-test-outside', ingredients: [{ ingredientId: 'skyr', amount: 150 }] };
const key = recipePhotoKey(recipe)!;
const snackKey = recipePhotoKey(snack)!;
const outsideKey = recipePhotoKey(outside)!;

async function fixture() {
  const db = createSqliteD1();
  const data = migrateAppData(createInitialData() as never);
  data.customRecipes = [recipe, snack, outside];
  data.mealPlans = [{ id: planId, startDate: '2026-12-01', days: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
    generator: 'deterministic', seed: 1, targets: { kcal: 1850, protein: 150 }, status: 'active',
    meals: [recipe, snack].map((item, index) => ({ id: `test-meal-${index}`, date: '2026-12-01', slot: item.slots[0], order: index, recipeId: item.id,
      servings: 1, locked: index === 0, status: 'planned', updatedAt: '2026-12-01T10:00:00Z' })) }];
  await writeUserData(db, user, data, 0, 'test-fixture');
  return { db, env: { DB: db } };
}
function upload(files: Array<{ name: string; bytes?: Uint8Array; type?: string }>, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const file of files) body.append('files', new Blob([new Uint8Array(file.bytes ?? jpeg)], { type: file.type ?? 'image/jpeg' }), file.name);
  return new Request(importUrl, { method: 'POST', headers: { Origin: origin, ...headers }, body });
}
beforeEach(resetRateLimits);

describe('temporary exact recipe image import', () => {
  it('requires the signed-in plan owner and shows a safe visible mapping including snacks', async () => {
    const { db, env } = await fixture();
    const before = await readUserData(db, user);
    expect((await handlePlanner(new Request(importUrl), env, null))?.status).toBe(401);
    expect((await handlePlanner(new Request(importUrl), env, 'someone-else'))?.status).toBe(404);
    expect((await handlePlanner(new Request(importUrl, { headers: { 'Sec-Fetch-Site': 'cross-site' } }), env, user))?.status).toBe(403);
    const response = await handlePlanner(new Request(importUrl, { headers: { 'Sec-Fetch-Site': 'none' } }), env, user);
    expect(response?.status).toBe(200);
    expect(response?.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(response?.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
    const html = await response!.text();
    expect(html).toContain(`data-recipe-id="${recipe.id}" data-photo-key="${key}"`);
    expect(html).toContain(`${snackKey}.jpg`);
    expect(html).toContain('Kwark &amp; fruit &lt;test&gt;');
    expect(html).not.toContain('Kwark & fruit <test>');
    expect(html).not.toContain(outsideKey);
    expect(html).toContain('selection-summary');
    expect(html).toContain('files.some(file=>!valid(file))');
    expect(await readUserData(db, user)).toEqual(before);
  });

  it('accepts only exact plan keys, stores snacks, and leaves all account and plan data unchanged', async () => {
    const { db, env } = await fixture();
    const before = await readUserData(db, user);
    const response = await handlePlanner(upload([{ name: `${key}.jpg` }, { name: `${snackKey}.jpg` }, { name: `${outsideKey}.jpg` }]), env, user);
    const result = await response!.json();
    expect(result.successful).toEqual([key, snackKey]);
    expect(result.failed).toMatchObject([{ photoKey: outsideKey, code: 'unknown_recipe' }]);
    expect((await readExactRecipeImage(db, user, key))?.bytes).toEqual(jpeg);
    expect((await readExactRecipeImage(db, user, snackKey))?.bytes).toEqual(jpeg);
    expect(await readUserData(db, user)).toEqual(before);
    const row = db.raw.prepare('SELECT metadata,expires_at FROM project73_culinary_recipe_images WHERE user_id = ? AND recipe_id = ?').get(user, key) as { metadata: string; expires_at: string };
    expect(JSON.parse(row.metadata)).toMatchObject({ provenance: 'ai_generated', photoKey: key });
    expect(row.expires_at).toBe('9999-12-31T23:59:59.999Z');
  });

  it('keeps the first accepted image on retries and isolates identical keys in different accounts', async () => {
    const { db, env } = await fixture();
    expect(await saveExactRecipeImage(db, user, key, jpeg)).toBe('successful');
    const otherBytes = Uint8Array.from([255, 216, 255, 225, 1, 2, 255, 217]);
    expect(await saveExactRecipeImage(db, user, key, otherBytes)).toBe('already_present');
    const url = `${origin}/api/planner/culinary/images/${key}`;
    expect((await handlePlanner(new Request(url), env, null))?.status).toBe(401);
    expect((await handlePlanner(new Request(url), env, 'someone-else'))?.status).toBe(404);
    const response = await handlePlanner(new Request(url, { headers: { 'Sec-Fetch-Site': 'none' } }), env, user);
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response?.headers.get('Vary')).toBe('Cookie, Authorization');
    expect(response?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(new Uint8Array(await response!.arrayBuffer())).toEqual(jpeg);
    expect((await handlePlanner(new Request(url, { headers: { Origin: 'https://other.example' } }), env, user))?.status).toBe(403);
    await saveExactRecipeImage(db, 'someone-else', key, otherBytes);
    await deleteCulinaryRecipeData(db, user);
    expect(await readExactRecipeImage(db, user, key)).toBeNull();
    expect((await readExactRecipeImage(db, 'someone-else', key))?.bytes).toEqual(otherBytes);
  });

  it('does not trust an exact-looking filename after the saved recipe changes', async () => {
    const { db, env } = await fixture();
    const snapshot = await readUserData(db, user);
    const data = snapshot.data!;
    data.customRecipes = data.customRecipes.map((item) => item.id === recipe.id ? { ...item, ingredients: [{ ingredientId: 'skyr', amount: 250 }] } : item);
    await writeUserData(db, user, data, snapshot.revision, 'recipe-changed');
    const response = await handlePlanner(upload([{ name: `${key}.jpg` }]), env, user);
    expect((await response!.json()).failed).toMatchObject([{ code: 'unknown_recipe' }]);
    expect(await readExactRecipeImage(db, user, key)).toBeNull();
  });

  it('rejects invalid names, image types, sizes and JPEG bytes before writing', async () => {
    const { db, env } = await fixture();
    const response = await handlePlanner(upload([
      { name: 'old-recipe-id.jpg' }, { name: `${key}.jpg`, type: 'text/html' },
      { name: `${key}.jpg`, bytes: new Uint8Array(200_001) },
      { name: `${key}.jpg`, bytes: new TextEncoder().encode('<script>bad</script>') },
    ]), env, user);
    expect((await response!.json()).failed.map((entry: { code: string }) => entry.code)).toEqual(['invalid_filename', 'unsupported_image', 'invalid_image_size', 'invalid_jpeg']);
    expect(await readExactRecipeImage(db, user, key)).toBeNull();
    expect((await handlePlanner(upload([{ name: `${key}.jpg` }], { Origin: 'https://other.example' }), env, user))?.status).toBe(403);
    expect((await handlePlanner(upload(Array.from({ length: 21 }, () => ({ name: `${key}.jpg` }))), env, user))?.status).toBe(400);
  });

  it('bounds actual request bytes even without Content-Length and never serves unmarked rows', async () => {
    const { db, env } = await fixture();
    const request = new Request(importUrl, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=test' },
      body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(5 * 1024 * 1024 + 1)); controller.close(); } }), duplex: 'half' } as RequestInit);
    expect((await handlePlanner(request, env, user))?.status).toBe(413);
    await ensureCulinaryImageSchema(db);
    db.raw.prepare('INSERT INTO project73_culinary_recipe_images VALUES (?,?,?,?,?,?,?)')
      .run(user, key, JSON.stringify({ kind: 'illustration', url: `/api/planner/culinary/images/${key}` }), btoa(String.fromCharCode(...jpeg)), 'image/jpeg', '2026-12-01', '9999-12-31');
    expect(await readExactRecipeImage(db, user, key)).toBeNull();
    expect((await handlePlanner(new Request(`${origin}/api/planner/culinary/images/${key}`), env, user))?.status).toBe(404);
  });
});
