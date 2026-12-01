import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import { json } from './http';
import { validRecipeJpeg } from './recipeImages';

const BASE_PATH = '/api/planner/culinary/product-images/';
const PRODUCT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
const MAX_PRODUCT_IMAGE_BYTES = 1024 * 1024;

interface ImageEnv { MEDIA?: MediaBucket }

async function accountPrefix(userId: string) {
  return `product-illustrations/v1/${await sha256Hex(userId)}/`;
}

function validStoredImage(object: { size?: number; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }) {
  return object.httpMetadata?.contentType === 'image/jpeg' && object.customMetadata?.kind === 'ai_illustration'
    && (object.size === undefined || (Number.isFinite(object.size) && object.size > 0 && object.size <= MAX_PRODUCT_IMAGE_BYTES));
}

/** One metadata listing replaces a network GET for every candidate; manual imports count too. */
export async function readPlannerProductImageKeys(media: MediaBucket, userId: string): Promise<Set<string>> {
  const prefix = await accountPrefix(userId);
  const found = new Set<string>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let pageNumber = 0; pageNumber < 8; pageNumber++) {
    const page = await media.list({ prefix, limit: 1000, include: ['httpMetadata', 'customMetadata'], ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      if (!object.key.startsWith(prefix) || !object.key.endsWith('.jpg') || !validStoredImage(object)) continue;
      const id = object.key.slice(prefix.length, -4);
      if (PRODUCT_ID.test(id)) found.add(id);
    }
    if (!page.truncated) return found;
    if (!page.cursor || seen.has(page.cursor)) throw new Error('Invalid product image listing cursor.');
    seen.add(page.cursor); cursor = page.cursor;
  }
  // An incomplete listing is not proof that a paid replacement image is needed.
  throw new Error('Product image listing exceeded its bounded scan.');
}

/** First-write-wins, including concurrent/manual uploads; never replaces a user's existing photo. */
export async function savePlannerProductImage(media: MediaBucket, userId: string, productId: string, bytes: Uint8Array): Promise<'successful' | 'already_present'> {
  if (!PRODUCT_ID.test(productId) || !validRecipeJpeg(bytes)) throw new TypeError('invalid_product_image');
  const key = `${await accountPrefix(userId)}${productId}.jpg`;
  const saved = await media.put(key, new Uint8Array(bytes).buffer, {
    onlyIf: new Headers({ 'If-None-Match': '*' }), httpMetadata: { contentType: 'image/jpeg' },
    customMetadata: { kind: 'ai_illustration', source: 'planner_image_api' },
  });
  if (saved !== null) return 'successful';
  const existing = await media.get(key);
  if (existing && validStoredImage(existing)) return 'already_present';
  throw new Error('existing_product_image_conflict');
}

/** Serves previously generated product illustrations only to the owning account. */
export async function handleProductImages(request: Request, env: ImageEnv, userId: string | null): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(BASE_PATH)) return null;
  if (!userId) return json({ code: 'auth_required' }, 401);
  const fetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site' || (origin && origin !== url.origin)) return json({ code: 'forbidden' }, 403);
  const productId = url.pathname.slice(BASE_PATH.length);
  if (request.method !== 'GET' || !PRODUCT_ID.test(productId)) return json({ code: 'not_found' }, 404);
  if (!env.MEDIA) return json({ code: 'persistence_unavailable' }, 503);

  try {
    // The private account prefix is the ownership boundary. A selected product can exist
    // only in a saved shopping plan, outside the bounded culinary catalogue snapshot.
    const object = await env.MEDIA.get(`${await accountPrefix(userId)}${productId}.jpg`);
    if (!object || !validStoredImage(object)) return json({ code: 'not_found' }, 404);

    return new Response(object.body, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
    } });
  } catch {
    return json({ code: 'persistence_unavailable' }, 503);
  }
}

/** Full account deletion includes plan-only illustrations, never other media or accounts. */
export async function deleteProductImages(media: MediaBucket | undefined, userId: string) {
  if (!media) return;
  const prefix = await accountPrefix(userId);
  const seen = new Set<string>();
  let cursor: string | undefined;
  while (true) {
    const page = await media.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    const keys = page.objects.map((object) => object.key).filter((key) => key.startsWith(prefix));
    for (let offset = 0; offset < keys.length; offset += 1000) {
      await media.delete(keys.slice(offset, offset + 1000));
    }
    if (!page.truncated) return;
    if (!page.cursor || seen.has(page.cursor)) throw new Error('Product illustration cleanup received an invalid continuation cursor.');
    cursor = page.cursor;
    seen.add(cursor);
  }
}
