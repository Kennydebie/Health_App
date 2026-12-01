import type { D1Database } from '../dataStore';
import type { MediaBucket } from '../media';
import { sha256Hex } from './crypto';
import { isSameSite, json, rateLimited } from './http';
import { getShoppingPlan } from './store';

const BASE_PATH = '/api/planner/culinary/product-images';
const MAX_PRODUCT_IMAGE_BYTES = 1024 * 1024;
const MAX_PRODUCT_IMAGE_BATCH_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 20;

type BackfillBucket = Omit<MediaBucket, 'put'> & {
  head(key: string): Promise<{ httpEtag: string; customMetadata?: Record<string, string> } | null>;
  put(key: string, value: ArrayBuffer, options: {
    onlyIf: Headers;
    httpMetadata: { contentType: string };
    customMetadata: Record<string, string>;
  }): Promise<unknown>;
};
interface ImageEnv { DB?: D1Database; MEDIA?: MediaBucket }
interface ImportResult { filename: string; productId: string | null; status: 'successful' | 'already_present' | 'failed'; code?: string }

async function accountPrefix(userId: string) {
  return `product-illustrations/v1/${await sha256Hex(userId)}/`;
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

async function importImages(request: Request, media: BackfillBucket, userId: string, eligible: Set<string>) {
  if (!isSameSite(request)) return json({ code: 'forbidden' }, 403);
  if (rateLimited(`${userId}:product-image-import`, 100, 60 * 60_000)) return json({ code: 'rate_limited' }, 429);
  if (!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('content-type') ?? '')) return json({ code: 'invalid_multipart' }, 415);
  let form: FormData | null;
  try { form = await boundedMultipart(request); }
  catch { return json({ code: 'invalid_multipart' }, 400); }
  if (!form) return json({ code: 'payload_too_large' }, 413);
  const entries = [...form.entries()];
  if (!entries.length || entries.length > MAX_FILES || entries.some(([name, value]) => name !== 'files' || typeof value === 'string')) return json({ code: 'invalid_file_batch', maxFiles: MAX_FILES }, 400);
  const prefix = await accountPrefix(userId);
  const results: ImportResult[] = [];
  for (const [, value] of entries) {
    const file = value as File;
    const match = /^([a-zA-Z0-9][a-zA-Z0-9_-]{0,119})(\.corrected)?\.jpg$/i.exec(file.name);
    const correction = Boolean(match?.[2]);
    const productId = match?.[1] ?? null;
    const result: ImportResult = { filename: file.name.slice(0, 160), productId, status: 'failed' };
    results.push(result);
    if (!productId) { result.code = 'invalid_filename'; continue; }
    if (file.type !== 'image/jpeg') { result.code = 'unsupported_image'; continue; }
    if (!file.size || file.size > MAX_PRODUCT_IMAGE_BYTES) { result.code = 'invalid_image_size'; continue; }
    try {
      if (!eligible.has(productId)) { result.code = 'unknown_product'; continue; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!jpeg(bytes)) { result.code = 'invalid_jpeg'; continue; }
      // R2 evaluates this condition atomically, preserving the first copy on retries/races.
      const key = `${prefix}${productId}.jpg`;
      const previous = correction ? await media.head(key) : null;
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
<h1>Productillustraties importeren</h1><p>Eenmalige import voor het ingelogde account. Kies JPEG-bestanden met de naam &lt;productId&gt;.jpg (maximaal 1 MB per bestand). Alleen Picnic-producten uit deze opgeslagen boodschappenlijst worden geaccepteerd. Alleen bestanden met het achtervoegsel <strong>.corrected.jpg</strong> vervangen de eerdere AI-illustratie van dat product.</p>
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
try{const response=await fetch(location.pathname+location.search,{method:'POST',body,credentials:'same-origin',headers:{Accept:'application/json'}});const data=await response.json();if(!response.ok||!Array.isArray(data.results))throw new Error(data.code||'import_failed');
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

/** Temporary, account-scoped importer for illustrations missing from a saved plan. */
export async function handleProductImageBackfill(request: Request, env: ImageEnv, userId: string): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== `${BASE_PATH}/import`) return null;
  const fetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site' || (origin && origin !== url.origin)) return json({ code: 'forbidden' }, 403);
  if (request.method !== 'GET' && request.method !== 'POST') return json({ code: 'not_found' }, 404);
  if (!env.DB || !env.MEDIA) return json({ code: 'persistence_unavailable' }, 503);
  const planId = url.searchParams.get('plan');
  if (!planId || !/^[a-zA-Z0-9_-]{1,120}$/.test(planId)) return json({ code: 'not_found' }, 404);
  try {
    const plan = await getShoppingPlan(env.DB, userId, planId);
    if (!plan) return json({ code: 'not_found' }, 404);
    if (request.method === 'GET') return importForm();
    const eligible = new Set(plan.items.flatMap((item) => [...item.lines, ...item.alternatives])
      .map((entry) => entry.product).filter((product) => product.source === 'picnic').map((product) => product.productId));
    return await importImages(request, env.MEDIA as BackfillBucket, userId, eligible);
  } catch {
    return json({ code: 'persistence_unavailable' }, 503);
  }
}
