import { describe, expect, it } from 'vitest';
import { createFoodPlannerState } from '../../src/lib/foodPlanner/state';
import { recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { Recipe } from '../../src/types/project73';
import { deleteCulinaryRecipeData, getCulinaryRecipePage, readCulinaryPlanningLibrary, rememberCulinaryRecipes } from './culinaryRecipes';
import { discoverCulinaryRecipeImages, readCulinaryRecipeImage, readExactRecipeImage, saveExactRecipeImage } from './recipeImages';
import { handlePlanner } from './plannerRoutes';
import { createSqliteD1 } from './testing/sqliteD1';

const sourceUrl = 'https://commons.wikimedia.org/wiki/File:Shakshuka.jpg';
const uploadUrl = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Shakshuka.jpg/480px-Shakshuka.jpg';
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
const recipe: Recipe = { id: 'licensed-dish', name: 'Shakshuka', slots: ['dinner'], prepMinutes: 10, totalMinutes: 20, method: 'pan', ingredients: [{ ingredientId: 'ei', amount: 150 }], steps: ['Gaar de eieren in tomatensaus.'], batchFriendly: false, tags: [], source: 'web', sourceUrl };
const info = (overrides: Record<string, unknown> = {}) => ({ descriptionurl: sourceUrl, thumburl: uploadUrl, mime: 'image/png', thumbmime: 'image/png', thumbwidth: 480, thumbheight: 320, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' }, Artist: { value: '<a href="https://example.test">Example Photographer</a>' } }, ...overrides });
function provider(imageInfo: Record<string, unknown> = info(), image: Response = new Response(png, { headers: { 'Content-Type': 'image/png' } })) {
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input); urls.push(url);
    expect(init?.redirect).toBe('manual');
    if (new URL(url).hostname === 'commons.wikimedia.org') return Response.json({ query: { pages: { '123': { title: 'File:Shakshuka.jpg', imageinfo: [imageInfo] } } } });
    return image.clone();
  };
  return { urls, fetcher };
}

describe('licensed recipe image discovery and private D1 cache', () => {
  it('serves the first accepted exact photo only to its own account and removes it on account deletion', async () => {
    const db = createSqliteD1();
    const key = recipePhotoKey(recipe)!;
    const photo = Uint8Array.from([255, 216, 255, 224, 0, 1, 255, 217]);
    const otherPhoto = Uint8Array.from([255, 216, 255, 225, 1, 2, 255, 217]);
    expect(await saveExactRecipeImage(db, 'one', key, photo)).toBe('successful');
    expect(await saveExactRecipeImage(db, 'one', key, otherPhoto)).toBe('already_present');
    const url = `https://app.example/api/planner/culinary/images/${key}`;
    expect((await handlePlanner(new Request(url), { DB: db }, null))?.status).toBe(401);
    expect((await handlePlanner(new Request(url), { DB: db }, 'two'))?.status).toBe(404);
    expect((await handlePlanner(new Request(url, { headers: { Origin: 'https://other.example' } }), { DB: db }, 'one'))?.status).toBe(403);
    const response = await handlePlanner(new Request(url, { headers: { 'Sec-Fetch-Site': 'none' } }), { DB: db }, 'one');
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response?.headers.get('Vary')).toBe('Cookie, Authorization');
    expect(response?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(new Uint8Array(await response!.arrayBuffer())).toEqual(photo);
    await saveExactRecipeImage(db, 'two', key, otherPhoto);
    await deleteCulinaryRecipeData(db, 'one');
    expect(await readExactRecipeImage(db, 'one', key)).toBeNull();
    expect((await readExactRecipeImage(db, 'two', key))?.bytes).toEqual(otherPhoto);
  });

  it('projects only the generated exact full-recipe key and keeps archived recipe contents intact', async () => {
    const db = createSqliteD1();
    const legacy = { ...recipe, image: '/assets/generic-dish.webp' };
    await rememberCulinaryRecipes(db, 'one', [legacy], [], [], '2026-12-01T10:00:00Z');
    const key = recipePhotoKey(legacy)!;
    await saveExactRecipeImage(db, 'one', key, Uint8Array.from([255, 216, 255, 224, 255, 217]));
    const page = await getCulinaryRecipePage(db, 'one', null, createFoodPlannerState());
    expect(page.recipes[0]).toMatchObject({ id: recipe.id, photoKey: key, image: `/api/planner/culinary/images/${key}` });
    expect(page.recipes[0].imageMetadata).toMatchObject({ provenance: 'ai_generated', photoKey: key });
    expect((await readCulinaryPlanningLibrary(db, 'one', []))[0]).toEqual(legacy);
    expect(JSON.stringify(page)).not.toContain('image_base64');
  });

  it('stores a licensed exact source image, attribution and raster bytes, uses its TTL and isolates accounts', async () => {
    const db = createSqliteD1();
    const remote = provider();
    const [found] = await discoverCulinaryRecipeImages(db, 'one', [recipe], remote);
    expect(found.image).toBe('/api/planner/culinary/images/licensed-dish');
    expect(found.imageMetadata).toMatchObject({ kind: 'source', sourceUrl, author: 'Example Photographer', license: 'CC BY-SA 4.0' });
    expect(remote.urls).toHaveLength(2);
    const cached = await readCulinaryRecipeImage(db, 'one', recipe.id);
    expect(cached?.bytes).toEqual(png);
    expect(cached?.cacheControl).toBe('private, max-age=86400');
    expect(await readCulinaryRecipeImage(db, 'two', recipe.id)).toBeNull();
    await discoverCulinaryRecipeImages(db, 'one', [recipe], remote);
    expect(remote.urls).toHaveLength(2);
  });

  it('keeps standalone legacy cache private but no longer renders it through the exact-photo route', async () => {
    const db = createSqliteD1();
    await discoverCulinaryRecipeImages(db, 'one', [recipe], provider());
    const path = 'https://project75.example/api/planner/culinary/images/' + recipe.id;
    expect((await handlePlanner(new Request(path), { DB: db }, null))?.status).toBe(401);
    expect((await handlePlanner(new Request(path), { DB: db }, 'two'))?.status).toBe(404);
    const response = await handlePlanner(new Request(path), { DB: db }, 'one');
    expect(response?.status).toBe(404);
    expect((await readCulinaryRecipeImage(db, 'one', recipe.id))?.bytes).toEqual(png);
  });

  it('preserves legacy Recipe.image and never fetches an unknown publisher without an approved API', async () => {
    const db = createSqliteD1();
    const remote = provider();
    const legacy = { ...recipe, image: '/assets/old-dish.webp', sourceUrl: 'https://publisher.example/recipe' };
    expect(await discoverCulinaryRecipeImages(db, 'one', [legacy], remote)).toEqual([legacy]);
    expect(await discoverCulinaryRecipeImages(db, 'one', [{ ...recipe, sourceUrl: 'http://127.0.0.1/private' }], remote)).toEqual([{ ...recipe, sourceUrl: 'http://127.0.0.1/private' }]);
    expect(remote.urls).toEqual([]);
    await rememberCulinaryRecipes(db, 'one', [legacy], [], [], '2026-12-01T10:00:00Z');
    expect((await readCulinaryPlanningLibrary(db, 'one', []))[0].image).toBe(legacy.image);
    expect((await getCulinaryRecipePage(db, 'one', null, createFoodPlannerState())).recipes[0].image).toBeNull();
  });

  it.each([
    ['unknown rights', info({ extmetadata: { LicenseShortName: { value: 'All rights reserved' } } })],
    ['license mismatch', info({ extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/publicdomain/zero/1.0/' }, Artist: { value: 'Someone' } } })],
    ['missing author', info({ extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' } } })],
    ['foreign image host', info({ thumburl: 'https://publisher.example/photo.png' })],
    ['credential URL', info({ thumburl: 'https://secret@upload.wikimedia.org/wikipedia/commons/a.png' })],
    ['SVG', info({ mime: 'image/svg+xml', thumbmime: 'image/svg+xml' })],
  ])('rejects %s and caches the fallback without further network calls', async (_label, imageInfo) => {
    const db = createSqliteD1();
    const remote = provider(imageInfo);
    expect((await discoverCulinaryRecipeImages(db, 'one', [recipe], remote))[0].imageMetadata).toBeUndefined();
    expect(await readCulinaryRecipeImage(db, 'one', recipe.id)).toBeNull();
    await discoverCulinaryRecipeImages(db, 'one', [recipe], remote);
    expect(remote.urls).toHaveLength(1);
  });

  it.each([
    ['redirect', new Response(null, { status: 302, headers: { Location: 'https://evil.example/x' } })],
    ['oversized body', new Response(new Uint8Array(200_001), { headers: { 'Content-Type': 'image/png' } })],
    ['HTML as raster', new Response('<script>alert(1)</script>', { headers: { 'Content-Type': 'image/png' } })],
  ])('rejects %s and never serves unsafe bytes', async (_label, response) => {
    const db = createSqliteD1();
    await discoverCulinaryRecipeImages(db, 'one', [recipe], provider(info(), response));
    expect(await readCulinaryRecipeImage(db, 'one', recipe.id)).toBeNull();
  });

  it('labels approved API search results as illustrations and bounds work per round', async () => {
    const db = createSqliteD1();
    const remote = provider();
    const recipes = ['a', 'b', 'c'].map((id) => ({ ...recipe, id, sourceUrl: 'https://publisher.example/shakshuka' }));
    const result = await discoverCulinaryRecipeImages(db, 'one', recipes, { ...remote, allowIllustrations: true, maxRecipes: 2 });
    expect(result.filter((item) => item.imageMetadata?.kind === 'illustration')).toHaveLength(2);
    expect(result[0].imageMetadata?.sourceUrl).toBe(sourceUrl);
    expect(remote.urls).toHaveLength(4);
    expect(result[2].image).toBeUndefined();
  });

  it('archives metadata for menus and clears images only during full account deletion', async () => {
    const db = createSqliteD1();
    const remembered = await rememberCulinaryRecipes(db, 'one', [recipe], [], [], '2026-12-01T10:00:00Z', provider());
    expect(remembered.recipes[0].imageMetadata?.license).toBe('CC BY-SA 4.0');
    expect((await readCulinaryPlanningLibrary(db, 'one', []))[0].image).toBe(remembered.recipes[0].image);
    const page = await getCulinaryRecipePage(db, 'one', null, createFoodPlannerState());
    expect(page.recipes[0].imageMetadata).toBeNull();
    expect(page.recipes[0].photoKey).toMatch(/^dish_v1_/);
    await rememberCulinaryRecipes(db, 'two', [recipe], [], [], '2026-12-01T10:00:00Z', provider());
    await deleteCulinaryRecipeData(db, 'one');
    expect(await readCulinaryRecipeImage(db, 'one', recipe.id)).toBeNull();
    expect(await readCulinaryRecipeImage(db, 'two', recipe.id)).not.toBeNull();
  });

  it('retains the licensed copy and its observation date when a stale refresh fails', async () => {
    const db = createSqliteD1();
    const [first] = await discoverCulinaryRecipeImages(db, 'one', [recipe], provider());
    db.raw.prepare('UPDATE project73_culinary_recipe_images SET expires_at = ? WHERE user_id = ?').run('2020-01-01T00:00:00Z', 'one');
    const offline = async () => { throw new Error('offline'); };
    const [cached] = await discoverCulinaryRecipeImages(db, 'one', [recipe], { fetcher: offline });
    expect(cached.imageMetadata).toEqual(first.imageMetadata);
    const bytes = await readCulinaryRecipeImage(db, 'one', recipe.id);
    expect(bytes?.bytes).toEqual(png);
    expect(bytes?.verifiedAt).toBe(first.imageMetadata?.verifiedAt);
  });
});
