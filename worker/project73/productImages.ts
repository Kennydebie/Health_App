import type { D1Database } from '../dataStore';
import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import { ensureCulinaryProductsSchema } from './culinaryProducts';
import { json } from './http';

const BASE_PATH = '/api/planner/culinary/product-images/';
const PRODUCT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
const MAX_PRODUCT_IMAGE_BYTES = 1024 * 1024;

interface ImageEnv { DB?: D1Database; MEDIA?: MediaBucket }

async function accountPrefix(userId: string) {
  return `product-illustrations/v1/${await sha256Hex(userId)}/`;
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
  if (!env.DB || !env.MEDIA) return json({ code: 'persistence_unavailable' }, 503);

  try {
    await ensureCulinaryProductsSchema(env.DB);
    const known = await env.DB.prepare('SELECT product_id FROM project73_culinary_products WHERE user_id = ? AND product_id = ?').bind(userId, productId).first();
    if (!known) return json({ code: 'not_found' }, 404);
    const object = await env.MEDIA.get(`${await accountPrefix(userId)}${productId}.jpg`);
    if (!object || object.httpMetadata?.contentType !== 'image/jpeg' || object.customMetadata?.kind !== 'ai_illustration'
      || (object.size !== undefined && object.size > MAX_PRODUCT_IMAGE_BYTES)) return json({ code: 'not_found' }, 404);

    return new Response(object.body, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
    } });
  } catch {
    return json({ code: 'persistence_unavailable' }, 503);
  }
}

/** Known product rows are retained until full account deletion. */
export async function deleteProductImages(db: D1Database, media: MediaBucket | undefined, userId: string) {
  if (!media) return;
  await ensureCulinaryProductsSchema(db);
  const rows = await db.prepare('SELECT product_id FROM project73_culinary_products WHERE user_id = ?').bind(userId).all<{ product_id: string }>();
  const prefix = await accountPrefix(userId);
  const keys = rows.results.filter((row) => PRODUCT_ID.test(row.product_id)).map((row) => `${prefix}${row.product_id}.jpg`);
  for (let offset = 0; offset < keys.length; offset += 1000) {
    await media.delete(keys.slice(offset, offset + 1000));
  }
}
