import imageSchema from '../../drizzle/0007_recipe_images.sql?raw';
import type { PlannerImageMetadata } from '../../src/types/plannerImage';
import type { Recipe } from '../../src/types/project73';
import { isRecipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { D1Database } from '../dataStore';

const ready = new WeakSet<D1Database>();
const CACHE_DAYS = 7;
const MAX_IMAGE_BYTES = 200_000;
const MAX_METADATA_BYTES = 120_000;
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';
const text = (value: unknown) => string(value).replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[entity]!).trim().slice(0, 250);

interface ImageRow { recipe_id: string; metadata: string | null; image_base64: string | null; content_type: string | null; checked_at: string; expires_at: string }
export interface RecipeImageOptions { fetcher?: typeof fetch; maxRecipes?: number; maxMs?: number; allowIllustrations?: boolean }

export async function ensureCulinaryImageSchema(db: D1Database) {
  if (ready.has(db)) return;
  const statements = imageSchema.split(';').map((part) => part.trim()).filter(Boolean).map((part) => db.prepare(part));
  if (db.batch) await db.batch(statements); else for (const statement of statements) await statement.run();
  ready.add(db);
}

/** Fixed provider hosts, HTTPS, no credentials, alternate ports, redirects or user-provided fetch URLs. */
function allowedUrl(value: unknown, host: string, prefix: string) {
  try {
    const url = new URL(string(value));
    return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password && !url.port && url.pathname.startsWith(prefix) ? url : null;
  } catch { return null; }
}

function commonsTitle(source: string | undefined) {
  const url = allowedUrl(source, 'commons.wikimedia.org', '/wiki/File:');
  if (!url) return null;
  try { return decodeURIComponent(url.pathname.slice('/wiki/'.length)); } catch { return null; }
}

function licensedFile(info: Obj, kind: PlannerImageMetadata['kind'], at: string): Omit<PlannerImageMetadata, 'url'> | null {
  const ext = obj(info.extmetadata);
  const license = text(obj(ext.LicenseShortName).value);
  const licenseUrl = allowedUrl(string(obj(ext.LicenseUrl).value).replace(/^http:/, 'https:'), 'creativecommons.org', '/');
  const knownLicense = /^(?:CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/i.test(license);
  const knownLicenseUrl = licenseUrl && /^\/(?:licenses\/by(?:-sa)?\/[1-4]\.0|publicdomain\/(?:zero|mark)\/1\.0)\/?$/.test(licenseUrl.pathname);
  const expectedLicensePath = /^CC BY-SA /i.test(license) ? `/licenses/by-sa/${license.split(' ').at(-1)}` : /^CC BY /i.test(license) ? `/licenses/by/${license.split(' ').at(-1)}` : /^CC0/i.test(license) ? '/publicdomain/zero/1.0' : '/publicdomain/mark/1.0';
  const sourceUrl = allowedUrl(info.descriptionurl, 'commons.wikimedia.org', '/wiki/File:');
  const image = allowedUrl(info.thumburl, 'upload.wikimedia.org', '/wikipedia/commons/');
  const author = text(obj(ext.Artist).value) || text(obj(ext.Credit).value) || null;
  // An unspecified or extra restricted license is never permission to copy a publisher's image.
  if (!knownLicense || !knownLicenseUrl || licenseUrl.pathname.replace(/\/$/, '') !== expectedLicensePath || !sourceUrl || !image || text(obj(ext.Restrictions).value) || (!author && !/CC0|Public domain/i.test(license))) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(string(info.thumbmime) || string(info.mime))) return null;
  const width = typeof info.thumbwidth === 'number' && info.thumbwidth > 0 ? info.thumbwidth : null;
  const height = typeof info.thumbheight === 'number' && info.thumbheight > 0 ? info.thumbheight : null;
  if ((width ?? 0) > 1600 || (height ?? 0) > 1600) return null;
  return { sourceUrl: sourceUrl.href, sourceName: 'Wikimedia Commons', author, license, licenseUrl: licenseUrl.href, kind, verifiedAt: at, width, height };
}

async function boundedBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) throw new Error('image_too_large');
  if (!response.body) throw new Error('empty_response');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let lengthRead = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      lengthRead += value.length;
      if (lengthRead > maxBytes) throw new Error('image_too_large');
      chunks.push(value);
    }
  } catch (error) { void reader.cancel().catch(() => undefined); throw error; }
  const bytes = new Uint8Array(lengthRead);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

function rasterType(bytes: Uint8Array) {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
function base64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 4096) binary += String.fromCharCode(...bytes.slice(offset, offset + 4096));
  return btoa(binary);
}
function metadata(row: ImageRow | undefined): PlannerImageMetadata | null {
  try { return row?.metadata ? JSON.parse(row.metadata) as PlannerImageMetadata : null; } catch { return null; }
}

interface ExactImageMetadata extends PlannerImageMetadata { provenance: 'ai_generated'; photoKey: string }
function exactMetadata(row: ImageRow | undefined, key: string): ExactImageMetadata | null {
  const value = metadata(row) as ExactImageMetadata | null;
  return isRecipePhotoKey(key) && value?.kind === 'illustration' && value.provenance === 'ai_generated'
    && value.photoKey === key && value.url === `/api/planner/culinary/images/${key}` ? value : null;
}

export function validRecipeJpeg(bytes: Uint8Array) {
  return bytes.length >= 5 && bytes.length <= MAX_IMAGE_BYTES && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
}

async function rowsFor(db: D1Database, userId: string, ids: string[], includeBytes = false) {
  if (!ids.length) return [];
  await ensureCulinaryImageSchema(db);
  // Archive pages only need metadata; never pull image bytes into every planner/status response.
  const columns = includeBytes ? '*' : 'recipe_id,metadata,checked_at,expires_at,NULL AS image_base64,NULL AS content_type';
  return (await db.prepare(`SELECT ${columns} FROM project73_culinary_recipe_images WHERE user_id = ? AND recipe_id IN (SELECT value FROM json_each(?))`).bind(userId, JSON.stringify(ids)).all<ImageRow>()).results;
}

export async function readCulinaryRecipeImageMetadata(db: D1Database, userId: string, ids: string[]) {
  return new Map((await rowsFor(db, userId, ids)).map((row) => [row.recipe_id, metadata(row)]));
}

/** Exact generated photos use a content fingerprint, independently of legacy title/source caches. */
export async function readExactRecipeImageMetadata(db: D1Database, userId: string, keys: string[]) {
  return new Map((await rowsFor(db, userId, keys.filter(isRecipePhotoKey))).map((row) => [row.recipe_id, exactMetadata(row, row.recipe_id)]));
}

export async function readExactRecipeImage(db: D1Database, userId: string, key: string) {
  if (!isRecipePhotoKey(key)) return null;
  const row = (await rowsFor(db, userId, [key], true))[0];
  if (!exactMetadata(row, key) || row?.content_type !== 'image/jpeg' || !row.image_base64 || row.image_base64.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) return null;
  try {
    const bytes = Uint8Array.from(atob(row.image_base64), (char) => char.charCodeAt(0));
    return validRecipeJpeg(bytes) ? { bytes, contentType: 'image/jpeg', cacheControl: 'private, no-store' } : null;
  } catch { return null; }
}

/** Atomic first-write-wins: a retry or concurrent submission never replaces an accepted exact photo. */
export async function saveExactRecipeImage(db: D1Database, userId: string, key: string, bytes: Uint8Array) {
  if (!isRecipePhotoKey(key) || !validRecipeJpeg(bytes)) throw new TypeError('invalid_recipe_image');
  await ensureCulinaryImageSchema(db);
  const at = new Date().toISOString();
  const details: ExactImageMetadata = { url: `/api/planner/culinary/images/${key}`, sourceUrl: '', sourceName: 'Project 75 · AI-illustratie', author: null,
    license: 'AI-gegenereerde illustratie', licenseUrl: '', kind: 'illustration', verifiedAt: at, width: null, height: null, provenance: 'ai_generated', photoKey: key };
  const inserted = await db.prepare(`INSERT OR IGNORE INTO project73_culinary_recipe_images
    (user_id,recipe_id,metadata,image_base64,content_type,checked_at,expires_at) VALUES (?,?,?,?,?,?,?)`)
    .bind(userId, key, JSON.stringify(details), base64(bytes), 'image/jpeg', at, '9999-12-31T23:59:59.999Z').run();
  if ((inserted.meta?.changes ?? 0) === 1) return 'successful' as const;
  if (await readExactRecipeImage(db, userId, key)) return 'already_present' as const;
  throw new Error('existing_image_conflict');
}

/** Authenticated response only. No external fetch at display time; client caches for one day. */
export async function readCulinaryRecipeImage(db: D1Database, userId: string, recipeId: string) {
  const row = (await rowsFor(db, userId, [recipeId], true))[0];
  if (!row?.image_base64 || !row.content_type || !metadata(row)) return null;
  const bytes = Uint8Array.from(atob(row.image_base64), (char) => char.charCodeAt(0));
  if (bytes.length > MAX_IMAGE_BYTES || rasterType(bytes) !== row.content_type) return null;
  return { bytes, contentType: row.content_type, cacheControl: 'private, max-age=86400', verifiedAt: row.checked_at };
}

/** Only explicitly licensed Commons API files are downloaded. Unknown publisher originals use the app fallback. */
export async function discoverCulinaryRecipeImages(db: D1Database, userId: string, recipes: Recipe[], options: RecipeImageOptions = {}): Promise<Recipe[]> {
  if (!recipes.length) return recipes;
  let existing: ImageRow[];
  try { existing = await rowsFor(db, userId, recipes.map((recipe) => recipe.id)); } catch { return recipes; }
  const cached = new Map(existing.map((row) => [row.recipe_id, row]));
  const result = recipes.map((recipe) => {
    const imageMetadata = metadata(cached.get(recipe.id));
    return imageMetadata ? { ...recipe, image: imageMetadata.url, imageMetadata } : recipe;
  });
  const deadline = Date.now() + Math.max(0, Math.min(8000, options.maxMs ?? 6000));
  const maxRecipes = Math.max(0, Math.min(3, options.maxRecipes ?? 2));
  const fetcher = options.fetcher ?? fetch;
  let checked = 0;
  for (let index = 0; index < result.length; index++) {
    const recipe = result[index];
    const previous = cached.get(recipe.id);
    if (checked >= maxRecipes || Date.now() + 400 >= deadline) break;
    if ((recipe.image && !metadata(previous)) || (previous && Date.parse(previous.expires_at) > Date.now())) continue;
    const sourceTitle = commonsTitle(recipe.sourceUrl);
    if (!sourceTitle && !options.allowIllustrations) continue;
    checked += 1;
    const at = new Date().toISOString();
    const expires = new Date(Date.now() + CACHE_DAYS * 86400_000).toISOString();
    let found: PlannerImageMetadata | null = null;
    let encoded: string | null = null;
    let contentType: string | null = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(2800, Math.max(1, deadline - Date.now())));
    try {
      const url = new URL(COMMONS_API);
      const params: Record<string, string> = { action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|mime|thumbmime|extmetadata', iiurlwidth: '480', iiextmetadatalanguage: 'en', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|Credit|Restrictions' };
      if (sourceTitle) params.titles = sourceTitle;
      else {
        params.generator = 'search'; params.gsrnamespace = '6'; params.gsrlimit = '3';
        params.gsrsearch = recipe.name.replace(/[^\p{L}\p{N}\s-]/gu, ' ').slice(0, 100) + ' filetype:bitmap';
      }
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      const response = await fetcher(url.href, { redirect: 'manual', signal: controller.signal, headers: { Accept: 'application/json', 'Api-User-Agent': 'HealthAppCulinaryImages/1.0 (https://github.com/kennydebie/health_app; licensed recipe illustration cache)' } });
      if (!response.ok || response.status >= 300 || !response.headers.get('content-type')?.includes('application/json')) throw new Error('image_metadata_unavailable');
      const payload = JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_METADATA_BYTES)));
      const pages = Object.values(obj(obj(obj(payload).query).pages));
      for (const raw of pages.slice(0, 3)) {
        const page = obj(raw);
        const info = obj((Array.isArray(page.imageinfo) ? page.imageinfo : [])[0]);
        if (!sourceTitle) {
          const words = recipe.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4 && !['voor', 'zonder', 'verse', 'with', 'groene', 'rode'].includes(word));
          const title = string(page.title).toLowerCase();
          if (!words.length || words.filter((word) => title.includes(word)).length < Math.min(2, words.length)) continue;
        }
        const candidate = licensedFile(info, sourceTitle ? 'source' : 'illustration', at);
        const imageUrl = allowedUrl(info.thumburl, 'upload.wikimedia.org', '/wikipedia/commons/');
        if (!candidate || !imageUrl) continue;
        const image = await fetcher(imageUrl.href, { redirect: 'manual', signal: controller.signal, headers: { Accept: 'image/jpeg,image/png,image/webp' } });
        if (!image.ok || image.status >= 300) continue;
        const bytes = await boundedBody(image, MAX_IMAGE_BYTES);
        const mime = rasterType(bytes);
        if (!mime || image.headers.get('content-type')?.split(';')[0] !== mime) continue;
        contentType = mime; encoded = base64(bytes);
        found = { ...candidate, url: `/api/planner/culinary/images/${encodeURIComponent(recipe.id)}` };
        break;
      }
    } catch { /* Missing permission, provider errors, unsafe media or timeout use the visual fallback. */ }
    finally { clearTimeout(timeout); }
    try {
      await db.prepare(`INSERT INTO project73_culinary_recipe_images (user_id,recipe_id,metadata,image_base64,content_type,checked_at,expires_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT (user_id,recipe_id) DO UPDATE SET metadata=COALESCE(excluded.metadata,metadata),image_base64=COALESCE(excluded.image_base64,image_base64),content_type=COALESCE(excluded.content_type,content_type),checked_at=excluded.checked_at,expires_at=excluded.expires_at`)
        .bind(userId, recipe.id, found ? JSON.stringify(found) : previous?.metadata ?? null, encoded ?? previous?.image_base64 ?? null, contentType ?? previous?.content_type ?? null, found ? at : previous?.checked_at ?? at, expires).run();
      if (found) result[index] = { ...recipe, image: found.url, imageMetadata: found };
    } catch { /* Images must never break menu generation. */ }
  }
  return result;
}

export async function deleteCulinaryRecipeImages(db: D1Database, userId: string) {
  await ensureCulinaryImageSchema(db);
  await db.prepare('DELETE FROM project73_culinary_recipe_images WHERE user_id = ?').bind(userId).run();
}
