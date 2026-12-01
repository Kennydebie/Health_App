import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { recipePhotoKey, type RecipePhotoIdentity } from '../../lib/project73/recipePhotoKey';
import { PlannerImage } from './PlannerImage';

const recipe: RecipePhotoIdentity = { id: 'citroenkip', name: 'Citroenkip', method: 'pan', ingredients: [{ ingredientId: 'kipfilet', amount: 150 }], steps: ['Bak de kip gaar.'] };
const render = (props: Parameters<typeof PlannerImage>[0]) => renderToStaticMarkup(createElement(PlannerImage, props));

describe('exact meal photo rendering', () => {
  it('requests only the content-bound meal image, with descriptive alternative text', () => {
    const markup = render({ recipe: { ...recipe, image: '/assets/food-planner/fish.jpg' } });
    expect(markup).toContain(`src="/api/planner/culinary/images/${recipePhotoKey(recipe)}"`);
    expect(markup).toContain('alt="Citroenkip"');
    expect(markup).not.toContain('fish.jpg');
    expect(markup).not.toContain('Sfeerbeeld');
  });

  it('leaves a neutral icon area for unrelated legacy and incomplete historical images', () => {
    for (const image of ['https://images.unsplash.com/photo-unrelated', '/assets/food-planner/breakfast.jpg', '/api/planner/culinary/images/web_old']) {
      const markup = render({ recipe: { name: 'Citroenkip', image }, showAttribution: true });
      expect(markup).toContain('planner-picture__fallback');
      expect(markup).not.toContain('<img');
      expect(markup).not.toContain('Sfeerbeeld');
      expect(markup).not.toContain(image);
    }
  });

  it('retains attribution only when its URL belongs to the exact selected image', () => {
    const url = `/api/planner/culinary/images/${recipePhotoKey(recipe)}`;
    const metadata = { url, sourceUrl: 'https://example.com/recipe', sourceName: 'Receptmaker', author: 'Kok', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', kind: 'source' as const, verifiedAt: '2026-12-02', width: 320, height: 320 };
    expect(render({ recipe: { ...recipe, imageMetadata: metadata }, showAttribution: true })).toContain('Receptmaker');
    expect(render({ recipe: { ...recipe, imageMetadata: { ...metadata, url: '/api/planner/culinary/images/wrong_recipe' } }, showAttribution: true })).not.toContain('Receptmaker');
  });

  it('keeps product image lookup and hero imagery', () => {
    expect(render({ kind: 'product', productId: 's123', label: 'Kipfilet' })).toContain('src="/api/planner/culinary/product-images/s123"');
    expect(render({ kind: 'hero' })).toContain('/assets/food-planner/hero.jpg');
  });
});
