import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CulinaryStatus } from '../../types/culinary';
import { CulinaryPanel } from './CulinaryPanel';

function knowledge(): CulinaryStatus {
  return {
    recipeCount: 123, recipeNextOffset: 1, productCount: 42, products: [], currentDiscovery: null, premium: null,
    repertoire: { days: 30, meals: 0, cuisines: 0, methods: 0, flavors: 0, mainIngredients: 0, vegetables: 0, sauces: 0, repeatedDishes: 0, common: [] },
    recipes: [{ id: 'recipe', name: 'Citroen-kappertjeskip', cuisine: 'italiaans', method: 'pan', flavors: ['citrus'],
      ingredients: [{ name: 'Kipfilet', amount: 150, unit: 'g' }], steps: ['Bak de kip gaar.'],
      sourceUrl: 'https://example.com/recipe', sourceName: 'Kookmaker', sourceAccess: 'video_metadata',
      lastPlannedAt: null, lastEatenAt: null, estimatedCostCents: null, costVerifiedAt: null,
      nutrition: { kcal: 500, protein: 40, fiber: 8 }, minutes: 25, difficulty: 'quick', rating: null }],
  };
}

describe('CulinaryPanel source and knowledge evidence', () => {
  it('distinguishes video metadata from a transcript and unknown costs from free food', () => {
    const markup = renderToStaticMarkup(createElement(CulinaryPanel, { knowledge: knowledge() }));
    expect(markup).toContain('Titel en videobeschrijving');
    expect(markup).not.toContain('Videotranscript geraadpleegd');
    expect(markup).toContain('Portiekosten onbekend');
    expect(markup).toContain('href="https://example.com/recipe"');
    expect(markup).toContain('123');
    expect(markup).toContain('42');
    expect(markup).toContain('Toon oudere recepten');
    expect(markup).toContain('Geschat per portie: 500 kcal');
    expect(markup).toContain('ingrediëntencatalogus');
  });

  it('never turns an unsafe source URL into a clickable link or claims empty knowledge exists', () => {
    const data = knowledge();
    data.recipes[0].sourceUrl = 'javascript:alert(1)';
    const markup = renderToStaticMarkup(createElement(CulinaryPanel, { knowledge: data }));
    expect(markup).not.toContain('javascript:');
    expect(markup).toContain('Geen receptbron vastgelegd');
    const pending = renderToStaticMarkup(createElement(CulinaryPanel, { knowledge: undefined }));
    expect(pending).toContain('zodra je account is gesynchroniseerd');
    expect(pending).not.toContain('in totaal opgeslagen');
  });

  it('shows a completed library without offering an empty next page', () => {
    const data = knowledge();
    data.recipeCount = 1;
    data.recipeNextOffset = null;
    data.recipes[0].sourceAccess = 'video_transcript';
    const markup = renderToStaticMarkup(createElement(CulinaryPanel, { knowledge: data }));
    expect(markup).toContain('Videotranscript geraadpleegd');
    expect(markup).toContain('1 van 1 opgeslagen recepten zichtbaar.');
    expect(markup).not.toContain('Toon oudere recepten');
  });

  it('uses a neutral card without unrelated meal photos and keeps searchable filters', () => {
    const data = knowledge();
    data.recipes[0].isFavorite = true;
    const markup = renderToStaticMarkup(createElement(CulinaryPanel, { knowledge: data }));
    expect(markup).toContain('culinary-recipe-card__photo');
    expect(markup).not.toContain('Sfeerbeeld');
    expect(markup).not.toContain('/assets/food-planner/vegetable.jpg');
    expect(markup).toContain('type="search"');
    expect(markup).toContain('Alle keukens');
    expect(markup).toContain('aria-label="Filter opgeslagen recepten"');
    expect(markup).toContain('Geprobeerd');
    expect(markup).toContain('Nog te proberen');
    expect(markup).toContain('opgehaalde recepten');
  });
});
