import { useState } from 'react';
import { Beef, Carrot, Cookie, CupSoda, Fish, Leaf, Milk, Package, Snowflake, UtensilsCrossed, Wheat } from 'lucide-react';
import { culinaryHeroImage, mealIllustration, safeCachedRecipeImage, safeIllustrationUrl, safeImageCredit, safePicnicImageUrl, type DisplayRecipeImage } from '../../lib/project73/plannerImages';
import type { PlannerImageMetadata } from '../../types/plannerImage';
import './plannerImage.css';

interface PlannerImageProps {
  kind?: 'meal' | 'product' | 'hero';
  recipe?: DisplayRecipeImage;
  category?: string | null;
  src?: string | null;
  productId?: string | null;
  label?: string;
  priority?: boolean;
  className?: string;
  showAttribution?: boolean;
}

interface Source {
  url: string;
  illustration: boolean;
  metadata?: PlannerImageMetadata;
  generated?: boolean;
}

function productIcon(category?: string | null, label?: string) {
  const key = (category ?? '').toLowerCase();
  const text = (label ?? '').toLowerCase();
  if (/vis|zalm|kabeljauw|tonijn|garnal|makreel|forel/.test(text) && /vlees_vis|diepvries|^$/.test(key)) return { Icon: Fish, tone: 'fish' };
  if (/vlees|gevogelte/.test(key)) return { Icon: Beef, tone: 'meat' };
  if (/groente|fruit/.test(key)) return { Icon: Carrot, tone: 'produce' };
  if (/zuivel|eieren/.test(key)) return { Icon: Milk, tone: 'dairy' };
  if (/kruiden|olie/.test(key)) return { Icon: Leaf, tone: 'produce' };
  if (/drank/.test(key)) return { Icon: CupSoda, tone: 'drink' };
  if (/huishoud/.test(key)) return { Icon: Package, tone: 'household' };
  if (/brood|granen/.test(key)) return { Icon: Wheat, tone: 'grain' };
  if (/snack|koek/.test(key) || /koek|chocolade|chips|reep/.test(text)) return { Icon: Cookie, tone: 'grain' };
  if (/diepvries/.test(key)) return { Icon: Snowflake, tone: 'fish' };
  return { Icon: UtensilsCrossed, tone: 'neutral' };
}

function photoSources(kind: NonNullable<PlannerImageProps['kind']>, recipe?: DisplayRecipeImage, src?: string | null, detailed = false, productId?: string | null): Source[] {
  if (kind === 'product') {
    const product = safePicnicImageUrl(src) ?? safeIllustrationUrl(src);
    const sources: Source[] = [];
    if (productId) sources.push({ url: `/api/planner/culinary/product-images/${encodeURIComponent(productId)}`, illustration: true, generated: true });
    if (product) sources.push({ url: product, illustration: false });
    return sources;
  }
  if (kind === 'hero') return [{ url: safeIllustrationUrl(src) ?? culinaryHeroImage, illustration: false }];
  const metadata = recipe?.imageMetadata;
  const approved = safeCachedRecipeImage(metadata?.url);
  let legacy = safeIllustrationUrl(recipe?.image ?? src);
  if (detailed && legacy?.startsWith('https://images.unsplash.com/')) {
    const url = new URL(legacy);
    url.searchParams.set('w', '960');
    legacy = url.href;
  }
  const result: Source[] = [];
  if (approved && metadata?.kind === 'source') result.push({ url: approved, illustration: false, metadata });
  if (legacy) result.push({ url: legacy, illustration: true });
  if (approved && metadata?.kind === 'illustration') result.push({ url: approved, illustration: true, metadata });
  result.push({ url: mealIllustration(recipe), illustration: true });
  return [...new Map(result.map((source) => [source.url, source])).values()];
}

export function PlannerImage({ kind = 'meal', recipe, category, src, productId, label, priority = false, className = '', showAttribution = false }: PlannerImageProps) {
  const sources = photoSources(kind, recipe, src, showAttribution, productId);
  // Keep failed requests local to this mounted image, never in account-independent storage.
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const active = sources.find((source) => !unavailable.includes(source.url));
  const name = label ?? recipe?.name ?? '';
  const { Icon, tone } = kind === 'product' ? productIcon(category, name) : { Icon: UtensilsCrossed, tone: 'produce' };
  const sourceUrl = safeImageCredit(active?.metadata?.sourceUrl);
  const licenseUrl = safeImageCredit(active?.metadata?.licenseUrl);
  const metadata = active?.metadata;
  const picture = <span className={`planner-picture planner-picture--${kind} planner-picture--${tone} ${showAttribution ? '' : className}`}>
    <span className="planner-picture__fallback" aria-hidden="true"><Icon /></span>
    {active ? <img key={active.url} src={active.url} alt={active.generated && loadedUrl === active.url ? `AI-illustratie van ${name}` : kind === 'meal' && !active.illustration ? name : ''} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} decoding="async" referrerPolicy="no-referrer" onLoad={() => setLoadedUrl(active.url)} onError={() => setUnavailable((previous) => previous.includes(active.url) ? previous : [...previous, active.url])} /> : null}
    {active?.generated && loadedUrl === active.url ? <span className="planner-picture__label planner-picture__label--ai">AI-<wbr />illustratie</span> : null}
    {kind === 'meal' && (!active || active.illustration) ? <span className="planner-picture__label">Sfeerbeeld</span> : null}
  </span>;
  if (!showAttribution) return picture;
  return <figure className={`planner-picture-figure ${className}`}>
    {picture}
    {metadata ? <figcaption className="planner-picture-credit">
      {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{metadata.sourceName}</a> : metadata.sourceName}
      {metadata.author ? ` · ${metadata.author}` : null}
      {licenseUrl ? <> · <a href={licenseUrl} target="_blank" rel="noreferrer">{metadata.license}</a></> : null}
    </figcaption> : null}
  </figure>;
}
