import { useId, useState } from 'react';
import { Check, Clock3, ExternalLink, Heart, Leaf, PlayCircle, Snowflake, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { getIngredient } from '../../data/project73/ingredients';
import { CUISINE_LABELS, rateRecipe } from '../../lib/foodPlanner/actions';
import { plannerState } from '../../lib/foodPlanner/cycle';
import { toggleFavoriteRecipe } from '../../lib/project73/actions';
import { nlNumber } from '../../lib/project73/format';
import { SLOT_LABELS } from '../../lib/project73/mealPlanner';
import { formatAmount, mealNutrition, scaleRecipe } from '../../lib/project73/recipeMath';
import { nutritionOverrides } from '../../lib/project73/selectors';
import type { AppController } from '../../state/useAppData';
import type { PlannedMeal, Recipe } from '../../types/project73';
import { EatenControls } from './MealRow';
import { PlannerImage } from './PlannerImage';
import './foodPlannerVisual.css';

export interface RecipeDetailsProps { recipe: Recipe; meal?: PlannedMeal; controller: AppController; onClose: () => void; open?: boolean }

function sourceLink(value: string | undefined) {
  if (!value) return null;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url : null; } catch { return null; }
}

/** The shared dialog supplies Escape, focus trapping, scroll lock and focus restoration. */
export function RecipeDetails({ recipe, meal, controller, onClose, open = true }: RecipeDetailsProps) {
  const [checked, setChecked] = useState<string[]>([]);
  const headingId = useId();
  const servings = meal?.servings ?? 1;
  const nutrition = mealNutrition(recipe, servings, getIngredient, nutritionOverrides(controller.data));
  const amounts = scaleRecipe(recipe, servings, getIngredient);
  const favorite = controller.data.favoriteRecipeIds.includes(recipe.id);
  const latestRating = [...plannerState(controller.data).history].reverse().find((entry) => entry.recipeId === recipe.id)?.rating;
  const source = sourceLink(recipe.sourceUrl);
  const video = source && (source.hostname === 'youtu.be' || /(^|\.)youtube\.com$/.test(source.hostname));
  const cuisine = recipe.cuisine ? CUISINE_LABELS[recipe.cuisine] : null;
  const timing = meal?.fromFreezerId ? 'Ontdooien en doorwarmen' : `${recipe.totalMinutes} minuten totaal`;
  const toggleIngredient = (id: string) => setChecked((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  return (
    <Modal open={open} onClose={onClose} title={recipe.name} subtitle={[cuisine, timing, meal ? SLOT_LABELS[meal.slot] : 'Recept uit je repertoire'].filter(Boolean).join(' · ')} size="large"
      footer={<div className="fp-recipe-footer"><button type="button" className={`p73-btn secondary${favorite ? ' fp-is-favorite' : ''}`} aria-pressed={favorite} onClick={() => controller.apply(toggleFavoriteRecipe(recipe.id))}><Heart size={17} fill={favorite ? 'currentColor' : 'none'} />{favorite ? 'Bewaard' : 'Bewaar recept'}</button>{meal ? <EatenControls meal={meal} controller={controller} /> : null}<button type="button" className="p73-btn ghost" onClick={onClose}>Sluiten</button></div>}>
      <div className="fp-recipe-detail">
        <div className="fp-recipe-cover">
          <PlannerImage recipe={recipe} className="fp-recipe-cover__image" label={recipe.name} showAttribution />
          <div className="fp-recipe-cover__tags"><span><Clock3 size={15} aria-hidden="true" />{timing}</span>{recipe.freezable ? <span><Snowflake size={15} aria-hidden="true" />Geschikt om in te vriezen</span> : null}{recipe.treat ? <span>Jouw vrije maaltijd</span> : null}</div>
        </div>
        <div className="fp-recipe-summary">
          <div><p className="fp-eyebrow">Jouw portie</p><p>{servings === 1 ? 'Hoeveelheden voor één basisportie.' : `${nlNumber(servings, 2)}× het basisrecept, passend bij je plan.`}{meal?.leftoverOfMealId ? ' Deze maaltijd komt uit een eerdere bereiding.' : ''}</p></div>
          <div className="fp-recipe-macros" aria-label="Voedingswaarden voor deze portie"><div><strong>{nlNumber(nutrition.totals.kcal)}</strong><span>kcal</span></div><div><strong>{nlNumber(nutrition.totals.protein)} g</strong><span>eiwit</span></div><div><strong>{nlNumber(nutrition.totals.carbs)} g</strong><span>koolhydraten</span></div><div><strong>{nlNumber(nutrition.totals.fat)} g</strong><span>vet</span></div><div><strong>{nlNumber(nutrition.totals.fiber)} g</strong><span>vezels</span></div></div>
        </div>
        <div className="fp-recipe-columns">
          <section className="fp-recipe-ingredients" aria-labelledby={`${headingId}-ingredients`}>
            <div className="fp-section-head"><div><p className="fp-eyebrow">Even klaarzetten</p><h3 id={`${headingId}-ingredients`}>Ingrediënten</h3></div><Leaf size={21} aria-hidden="true" /></div>
            <p className="fp-small-note">Tik af wat je hebt klaargezet.</p>
            <ul>{amounts.map((item, index) => {
              const id = `${item.ingredient.id}_${index}`;
              return <li key={id}><label className={checked.includes(id) ? 'is-checked' : ''}><input type="checkbox" checked={checked.includes(id)} onChange={() => toggleIngredient(id)} /><span className="fp-ingredient-check" aria-hidden="true">{checked.includes(id) ? <Check size={13} /> : null}</span><span>{item.ingredient.name}{item.optional ? <small>optioneel, niet meegerekend</small> : null}</span><strong>{formatAmount(item.amount, item.unit)}</strong></label></li>;
            })}</ul>
          </section>
          <section className="fp-recipe-method" aria-labelledby={`${headingId}-method`}>
            <div className="fp-section-head"><div><p className="fp-eyebrow">Aan de slag</p><h3 id={`${headingId}-method`}>Zo maak je het</h3></div><span className="fp-time-note">{recipe.prepMinutes} min voorbereiden</span></div>
            <ol>{recipe.steps.map((step, index) => <li key={`${index}_${step}`}><span className="fp-step-number" aria-hidden="true">{index + 1}</span><p>{step}</p></li>)}</ol>
            {meal?.replacementNote ? <p className="fp-recipe-note">{meal.replacementNote}</p> : null}
          </section>
        </div>
        <div className="fp-recipe-bottom">
          <div><p className="fp-eyebrow">Inspiratie & bron</p>{source ? <a href={source.href} target="_blank" rel="noreferrer noopener" className="fp-source-link">{video ? <PlayCircle size={19} aria-hidden="true" /> : <ExternalLink size={17} aria-hidden="true" />}<span>{video ? 'Bekijk de bereiding op YouTube' : recipe.sourceName || source.hostname.replace(/^www\./, '')}</span></a> : <p>Een basisrecept van Project 75.</p>}<p className="fp-small-note">{source ? 'Je geplande hoeveelheden en voedingswaarden zijn aangepast aan jouw portie.' : 'Geen externe receptbron vastgelegd.'}</p></div>
          <div><p className="fp-eyebrow">Voor de volgende keer</p><div className="fp-rating-actions"><button type="button" className={`p73-btn secondary small${latestRating === 'liked' ? ' active' : ''}`} aria-pressed={latestRating === 'liked'} onClick={() => controller.apply(rateRecipe(recipe.id, latestRating === 'liked' ? undefined : 'liked'))}><ThumbsUp size={16} />Lekker</button><button type="button" className={`p73-btn ghost small${latestRating === 'disliked' ? ' active' : ''}`} aria-pressed={latestRating === 'disliked'} onClick={() => controller.apply(rateRecipe(recipe.id, latestRating === 'disliked' ? undefined : 'disliked'))}><ThumbsDown size={16} />Minder mijn smaak</button></div></div>
        </div>
        <p className="fp-small-note fp-nutrition-note">{nutrition.hasEstimates ? 'Voedingswaarden zijn deels geschat met referentiegegevens. Beschikbare Picnic-etiketten vervangen die schattingen.' : 'Voedingswaarden zijn berekend met de gecontroleerde productetiketten.'} Optionele extra’s tellen pas mee wanneer je ze apart registreert.</p>
      </div>
    </Modal>
  );
}
