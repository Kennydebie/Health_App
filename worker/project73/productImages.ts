import type { D1Database } from '../dataStore';
import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import { ensureCulinaryProductsSchema } from './culinaryProducts';
import { isSameSite, json, rateLimited } from './http';

const BASE_PATH = '/api/planner/culinary/product-images';
const PRODUCT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
export const MAX_PRODUCT_IMAGE_BYTES = 1024 * 1024;
export const MAX_PRODUCT_IMAGE_BATCH_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 20;

interface ImageEnv { DB?: D1Database; MEDIA?: MediaBucket }
interface ImportResult { filename: string; productId: string | null; status: 'successful' | 'already_present' | 'failed'; code?: string }

async function accountPrefix(userId: string) {
  return `product-illustrations/v1/${await sha256Hex(userId)}/`;
}

async function knownProduct(db: D1Database, userId: string, productId: string) {
  return db.prepare('SELECT product_id FROM project73_culinary_products WHERE user_id = ? AND product_id = ? LIMIT 1').bind(userId, productId).first<{ product_id: string }>();
}

/** Fixed JPEG signature and end marker; browsers never receive uploaded HTML/SVG. */
function jpeg(bytes: Uint8Array) {
  return bytes.length >= 5 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
}

/** Bound the stream itself: Content-Length is optional and cannot be trusted. */
async function boundedMultipart(request: Request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_PRODUCT_IMAGE_BATCH_BYTES)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_PRODUCT_IMAGE_BATCH_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new Response(bytes, { headers: { 'Content-Type': request.headers.get('content-type')! } }).formData();
}

async function importImages(request: Request, db: D1Database, media: MediaBucket, userId: string) {
  if (!isSameSite(request)) return json({ code: 'forbidden' }, 403);
  if (rateLimited(`${userId}:product-image-import`, 100, 60 * 60_000)) return json({ code: 'rate_limited' }, 429);
  if (!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('content-type') ?? '')) return json({ code: 'invalid_multipart' }, 415);
  let form: FormData | null;
  try { form = await boundedMultipart(request); }
  catch { return json({ code: 'invalid_multipart' }, 400); }
  if (!form) return json({ code: 'payload_too_large' }, 413);
  const entries = [...form.entries()];
  if (!entries.length || entries.length > MAX_FILES || entries.some(([name, value]) => name !== 'files' || typeof value === 'string')) return json({ code: 'invalid_file_batch', maxFiles: MAX_FILES }, 400);
  await ensureCulinaryProductsSchema(db);
  const prefix = await accountPrefix(userId);
  const results: ImportResult[] = [];
  for (const [, value] of entries) {
    const file = value as File;
    const match = /^([a-zA-Z0-9][a-zA-Z0-9_-]{0,119})(\.corrected)?\.jpg$/i.exec(file.name);
    const productId = match?.[1] ?? null;
    const correction = Boolean(match?.[2]);
    const result: ImportResult = { filename: file.name.slice(0, 160), productId, status: 'failed' };
    results.push(result);
    if (!productId) { result.code = 'invalid_filename'; continue; }
    if (file.type !== 'image/jpeg') { result.code = 'unsupported_image'; continue; }
    if (!file.size || file.size > MAX_PRODUCT_IMAGE_BYTES) { result.code = 'invalid_image_size'; continue; }
    try {
      if (!await knownProduct(db, userId, productId)) { result.code = 'unknown_product'; continue; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!jpeg(bytes)) { result.code = 'invalid_jpeg'; continue; }
      const key = `${prefix}${productId}.jpg`;
      const previous = correction ? await media.head?.(key) : null;
      if (correction && (!previous?.httpEtag || previous.customMetadata?.kind !== 'ai_illustration')) {
        result.code = 'no_ai_image_to_correct';
        continue;
      }
      const stored = await media.put(key, bytes.buffer, {
        onlyIf: new Headers(previous ? { 'If-Match': previous.httpEtag } : { 'If-None-Match': '*' }),
        httpMetadata: { contentType: 'image/jpeg' },
        customMetadata: { kind: 'ai_illustration', productId, importedAt: new Date().toISOString() },
      });
      if (correction && stored === null) result.code = 'image_changed_retry';
      else result.status = stored === null ? 'already_present' : 'successful';
    } catch { result.code = 'storage_unavailable'; }
  }
  return json({
    ok: results.every((result) => result.status !== 'failed'),
    successful: results.filter((result) => result.status === 'successful').map((result) => result.productId),
    alreadyPresent: results.filter((result) => result.status === 'already_present').map((result) => result.productId),
    failed: results.filter((result) => result.status === 'failed'),
    results,
  });
}

/** Temporary, unlinked operator page. Runs only after an explicit file-picker submission. */
function importForm() {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Productillustraties importeren</title>
<style nonce="${nonce}">body{font:16px system-ui;max-width:760px;margin:3rem auto;padding:0 1rem;line-height:1.6}button,input{font:inherit;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f4f0;padding:1rem}label{display:block}</style></head><body>
<h1>Productillustraties importeren</h1><p>Eenmalige import voor het ingelogde account. Kies JPEG-bestanden met de naam &lt;productId&gt;.jpg (maximaal 1 MB per bestand). Alleen bekende producten worden geaccepteerd. Alleen bestanden met het achtervoegsel <strong>.corrected.jpg</strong> vervangen de eerdere AI-illustratie van dat product.</p>
<form id="import-form" method="post" enctype="multipart/form-data"><label for="files">JPEG-bestanden</label><input id="files" name="files" type="file" accept="image/jpeg,.jpg" multiple required><details open><summary id="selection-summary">Geen bestanden geselecteerd</summary><ul id="selection" aria-label="Geselecteerde JPEG-bestanden"></ul></details><button id="submit" type="submit" disabled>Geselecteerde afbeeldingen importeren</button></form><pre id="results" role="status" aria-live="polite">Nog niets geïmporteerd.</pre>
<script nonce="${nonce}">
const form=document.getElementById('import-form'),input=document.getElementById('files'),button=document.getElementById('submit'),output=document.getElementById('results');
input.addEventListener('change',()=>{
const files=Array.from(input.files||[]);const list=document.getElementById('selection');
list.replaceChildren(...files.map(file=>{const row=document.createElement('li');row.textContent=file.name;return row;}));
document.getElementById('selection-summary').textContent=files.length+' bestand(en) geselecteerd';
button.disabled=files.length===0;
});
form.addEventListener('submit',async(event)=>{
event.preventDefault();const files=Array.from(input.files||[]);if(!files.length)return;button.disabled=true;input.disabled=true;
const report={total:files.length,processed:0,successful:[],alreadyPresent:[],failed:[]};
const show=()=>{output.textContent=JSON.stringify(report,null,2);};show();
try{for(let offset=0;offset<files.length;){const batch=[];let bytes=0;while(offset<files.length&&batch.length<20&&(batch.length===0||bytes+files[offset].size<7*1024*1024)){const file=files[offset++];batch.push(file);bytes+=file.size;}
const body=new FormData();for(const file of batch)body.append('files',file,file.name);
try{const response=await fetch(location.pathname,{method:'POST',body,credentials:'same-origin',headers:{Accept:'application/json'}});const data=await response.json();if(!response.ok||!Array.isArray(data.results))throw new Error(data.code||'import_failed');
for(const item of data.results){if(item.status==='successful')report.successful.push(item.productId);else if(item.status==='already_present')report.alreadyPresent.push(item.productId);else report.failed.push(item);}}
catch{for(const file of batch)report.failed.push({filename:file.name,code:'batch_failed_retry_safe'});}report.processed+=batch.length;show();}}
finally{button.disabled=false;input.disabled=false;show();}});
</script></body></html>`;
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  } });
}

/** Authentication is checked here as well as by the planner router; no provider calls occur. */
export async function handleProductImages(request: Request, env: ImageEnv, userId: string | null): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith(`${BASE_PATH}/`)) return null;
  if (!userId) return json({ code: 'auth_required' }, 401);
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site' || (request.headers.has('origin') && request.headers.get('origin') !== new URL(request.url).origin)) return json({ code: 'forbidden' }, 403);
  if (!env.DB || !env.MEDIA) return json({ code: 'persistence_unavailable' }, 503);
  if (path === `${BASE_PATH}/import`) {
    if (request.method === 'GET') return importForm();
    if (request.method !== 'POST') return json({ code: 'not_found' }, 404);
    try { return await importImages(request, env.DB, env.MEDIA, userId); }
    catch { return json({ code: 'persistence_unavailable' }, 503); }
  }
  const productId = path.slice(BASE_PATH.length + 1);
  if (request.method !== 'GET' || !PRODUCT_ID.test(productId)) return json({ code: 'not_found' }, 404);
  try {
    await ensureCulinaryProductsSchema(env.DB);
    if (!await knownProduct(env.DB, userId, productId)) return json({ code: 'not_found' }, 404);
    const object = await env.MEDIA.get(`${await accountPrefix(userId)}${productId}.jpg`);
    if (!object || object.httpMetadata?.contentType !== 'image/jpeg' || object.customMetadata?.kind !== 'ai_illustration'
      || (object.size !== undefined && object.size > MAX_PRODUCT_IMAGE_BYTES)) return json({ code: 'not_found' }, 404);
    return new Response(object.body, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
    } });
  } catch { return json({ code: 'persistence_unavailable' }, 503); }
}

/** Known product rows are retained until full account deletion, so no extra manifest is needed. */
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
