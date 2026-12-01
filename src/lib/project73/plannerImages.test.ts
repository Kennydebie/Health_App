import { describe, expect, it } from 'vitest';
import { mealIllustration, safeCachedRecipeImage, safeIllustrationUrl, safePicnicImageUrl } from './plannerImages';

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

  it('restricts cached media to the account route and permits local illustration paths', () => {
    expect(safeCachedRecipeImage('/api/planner/culinary/images/web_123')).not.toBeNull();
    expect(safeCachedRecipeImage('/api/planner/culinary/images/../data')).toBeNull();
    expect(safeCachedRecipeImage('https://example.test/recipe.jpg')).toBeNull();
    expect(safeIllustrationUrl('/assets/food-planner/lunch.jpg')).not.toBeNull();
    expect(safeIllustrationUrl('/assets/../../private/photo.jpg')).toBeNull();
    expect(safeIllustrationUrl('javascript:alert(1)')).toBeNull();
  });

  it('chooses a recognisable fallback by course and protein without using remote URLs', () => {
    expect(mealIllustration({ name: 'Yoghurt', slots: ['breakfast'] })).toContain('breakfast.jpg');
    expect(mealIllustration({ name: 'Broodje', slots: ['lunch'], mainProtein: 'kipfilet' })).toContain('lunch.jpg');
    expect(mealIllustration({ name: 'Kabeljauw', slots: ['dinner'], mainProtein: 'kabeljauw' })).toContain('fish.jpg');
    expect(mealIllustration({ name: 'Steak', slots: ['dinner'], mainProtein: 'biefstuk' })).toContain('meat.jpg');
    expect(mealIllustration({ name: 'Aubergineschotel' })).toContain('vegetable.jpg');
  });
});
