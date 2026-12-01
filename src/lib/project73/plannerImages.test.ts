import { describe, expect, it } from 'vitest';
import { exactRecipeImageUrl, safeCachedRecipeImage, safeIllustrationUrl, safePicnicImageUrl } from './plannerImages';
import { recipePhotoKey, type RecipePhotoIdentity } from './recipePhotoKey';

const recipe: RecipePhotoIdentity = { id: 'kip', name: 'Citroenkip', method: 'pan', ingredients: [{ ingredientId: 'kipfilet', amount: 150 }], steps: ['Bak de kip gaar.'] };

describe('Food Planner media sources', () => {
  it('only accepts the supported Picnic storefront thumbnail URLs', () => {
    const url = 'https://storefront-prod.nl.picnicinternational.com/static/images/abc_123/small.png';
    expect(safePicnicImageUrl(url)).toBe(url);
    for (const unsafe of [
      url.replace('https:', 'http:'),
      url.replace('.com/', '.com.example.org/'),
      url.replace('https://', 'https://secret@'),
      url + '?auth=secret',
      url.replace('/small.png', '/extra-large.png'),
      url.replace('/static/images/', '/other/'),
    ]) expect(safePicnicImageUrl(unsafe)).toBeNull();
  });

  it('restricts recipe cache URLs to exact keys while retaining product/hero illustration paths', () => {
    expect(safeCachedRecipeImage(`/api/planner/culinary/images/${recipePhotoKey(recipe)}`)).not.toBeNull();
    expect(safeCachedRecipeImage('/api/planner/culinary/images/web_123')).toBeNull();
    expect(safeCachedRecipeImage('/api/planner/culinary/images/../data')).toBeNull();
    expect(safeCachedRecipeImage('https://example.test/recipe.jpg')).toBeNull();
    expect(safeIllustrationUrl('/assets/food-planner/lunch.jpg')).not.toBeNull();
    expect(safeIllustrationUrl('/assets/../../private/photo.jpg')).toBeNull();
    expect(safeIllustrationUrl('javascript:alert(1)')).toBeNull();
  });

  it('only addresses the exact recipe, ignoring legacy images and a stale projected key', () => {
    const exact = `/api/planner/culinary/images/${recipePhotoKey(recipe)}`;
    expect(exactRecipeImageUrl({ ...recipe, photoKey: 'dish_v1_1111111111111111', image: 'https://images.unsplash.com/photo-unrelated' })).toBe(exact);
    expect(exactRecipeImageUrl({ name: 'Steak', slots: ['dinner'], mainProtein: 'biefstuk', image: '/assets/food-planner/meat.jpg' })).toBeNull();
    expect(exactRecipeImageUrl({ name: 'Yoghurt', imageMetadata: {
      url: '/api/planner/culinary/images/web_123', sourceUrl: 'https://example.com/old-image', sourceName: 'Legacy',
      author: null, license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      kind: 'source', verifiedAt: '2026-12-01', width: 480, height: 320,
    } })).toBeNull();
  });

  it('accepts a validated archive projection, but not incomplete recipe content with a stale projection', () => {
    const photoKey = recipePhotoKey(recipe)!;
    expect(exactRecipeImageUrl({ id: recipe.id, name: recipe.name, photoKey })).toBe(`/api/planner/culinary/images/${photoKey}`);
    expect(exactRecipeImageUrl({ name: recipe.name, photoKey })).toBeNull();
    expect(exactRecipeImageUrl({ id: recipe.id, name: recipe.name, photoKey: '../other' })).toBeNull();
    expect(exactRecipeImageUrl({ ...recipe, steps: [], photoKey })).toBeNull();
  });
});
