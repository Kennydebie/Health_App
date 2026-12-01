import { readUserData, type D1Database } from '../dataStore';
import { allRecipes } from '../../src/lib/project73/selectors';
import { isRecipePhotoKey, recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import { isSameSite, json, rateLimited } from './http';
import { readExactRecipeImageMetadata, saveExactRecipeImage, validRecipeJpeg } from './recipeImages';
import { handlePlannerMcp } from './plannerMcp';
import type { PlannerEnv } from './plannerRun';

const IMPORT_PATH = '/api/planner/culinary/images/import';
const MAX_FILE_BYTES = 200_000;
const MAX_BATCH_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 20;
interface EligibleRecipe { id: string; name: string }
interface ImportResult { filename: string; photoKey: string | null; status: 'successful' | 'already_present' | 'failed'; code?: string }

/** Limit the actual multipart stream, including when Content-Length is absent or inaccurate. */
async function boundedMultipart(request: Request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_BATCH_BYTES)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BATCH_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new Response(bytes, { headers: { 'Content-Type': request.headers.get('content-type')! } }).formData();
}

async function importImages(request: Request, db: D1Database, userId: string, eligible: Map<string, EligibleRecipe>) {
  if (rateLimited(`${userId}:recipe-image-import`, 100, 60 * 60_000)) return json({ code: 'rate_limited' }, 429);
  if (!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('content-type') ?? '')) return json({ code: 'invalid_multipart' }, 415);
  let form: FormData | null;
  try { form = await boundedMultipart(request); }
  catch { return json({ code: 'invalid_multipart' }, 400); }
  if (!form) return json({ code: 'payload_too_large' }, 413);
  const entries = [...form.entries()];
  if (!entries.length || entries.length > MAX_FILES || entries.some(([name, value]) => name !== 'files' || typeof value === 'string')) return json({ code: 'invalid_file_batch', maxFiles: MAX_FILES }, 400);
  const results: ImportResult[] = [];
  for (const [, value] of entries) {
    const file = value as File;
    const candidate = file.name.endsWith('.jpg') ? file.name.slice(0, -4) : null;
    const photoKey = isRecipePhotoKey(candidate) ? candidate : null;
    const result: ImportResult = { filename: file.name.slice(0, 160), photoKey, status: 'failed' };
    results.push(result);
    if (!photoKey) { result.code = 'invalid_filename'; continue; }
    if (!eligible.has(photoKey)) { result.code = 'unknown_recipe'; continue; }
    if (file.type !== 'image/jpeg') { result.code = 'unsupported_image'; continue; }
    if (!file.size || file.size > MAX_FILE_BYTES) { result.code = 'invalid_image_size'; continue; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!validRecipeJpeg(bytes)) { result.code = 'invalid_jpeg'; continue; }
      result.status = await saveExactRecipeImage(db, userId, photoKey, bytes);
    } catch { result.code = 'storage_unavailable'; }
  }
  return json({ ok: results.every((result) => result.status !== 'failed'),
    successful: results.filter((result) => result.status === 'successful').map((result) => result.photoKey),
    alreadyPresent: results.filter((result) => result.status === 'already_present').map((result) => result.photoKey),
    failed: results.filter((result) => result.status === 'failed'), results });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

/** Temporary operator form. Selecting files only previews filenames; the button starts the import. */
function importForm(eligible: Map<string, EligibleRecipe>, allStored: boolean) {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Exacte receptbeelden importeren</title>
<style nonce="${nonce}">body{font:16px system-ui;max-width:820px;margin:3rem auto;padding:0 1rem;line-height:1.6}button,input{font:inherit;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f4f0;padding:1rem}label{display:block}code{overflow-wrap:anywhere}li{margin:.5rem 0}</style></head><body>
<h1>Exacte receptbeelden importeren</h1><p>Eenmalige import voor het ingelogde account en dit opgeslagen maaltijdplan, inclusief tussendoortjes. Kies JPEG-bestanden met de exacte naam &lt;photoKey&gt;.jpg, maximaal 200.000 bytes per bestand. Bestaande exacte beelden worden behouden. Je menu en accountgegevens worden niet gewijzigd.</p>
<details open><summary>${eligible.size} toegestane receptbeelden uit dit plan</summary><ul aria-label="Toegestane recepten en bestandsnamen">${[...eligible].map(([key, recipe]) => `<li data-recipe-id="${escapeHtml(recipe.id)}" data-photo-key="${key}"><strong>${escapeHtml(recipe.name)}</strong><br><span>Recept-ID: ${escapeHtml(recipe.id)}</span><br><code>${key}.jpg</code></li>`).join('')}</ul></details>
<form id="import-form" method="post" enctype="multipart/form-data"><label for="files">JPEG-bestanden</label><input id="files" name="files" type="file" accept="image/jpeg,.jpg" multiple required><details open><summary id="selection-summary">Geen bestanden geselecteerd</summary><ul id="selection" aria-label="Geselecteerde JPEG-bestanden"></ul></details><button id="submit" type="submit" disabled>Geselecteerde afbeeldingen importeren</button></form><pre id="results" role="status" aria-label="Importstatus" aria-live="polite">Nog niets geïmporteerd.</pre>
<button id="verify-refresh" type="button"${allStored ? '' : ' disabled'}>Controleer automatische beeldaanvulling (maximaal 2 beelden)</button><pre id="refresh-result" role="status" aria-label="Beeldtaakstatus" aria-live="polite">${allStored ? 'Gereed voor eenmalige controle.' : 'Importeer eerst de gekozen receptbeelden.'}</pre>
<script nonce="${nonce}">
const eligible=new Set(${JSON.stringify([...eligible.keys()])});
const form=document.getElementById('import-form'),input=document.getElementById('files'),button=document.getElementById('submit'),output=document.getElementById('results');
const verify=document.getElementById('verify-refresh'), refreshResult=document.getElementById('refresh-result');
const valid=file=>file.name.endsWith('.jpg')&&eligible.has(file.name.slice(0,-4))&&file.type==='image/jpeg'&&file.size>0&&file.size<=200000;
input.addEventListener('change',()=>{const files=Array.from(input.files||[]);const list=document.getElementById('selection');
list.replaceChildren(...files.map(file=>{const row=document.createElement('li');row.textContent=file.name+' — '+file.size+' bytes — '+(valid(file)?'geschikt':'niet toegestaan');return row;}));
document.getElementById('selection-summary').textContent=files.length+' bestand(en) geselecteerd';button.disabled=files.length===0||files.some(file=>!valid(file));});
form.addEventListener('submit',async(event)=>{event.preventDefault();const files=Array.from(input.files||[]);if(!files.length||files.some(file=>!valid(file)))return;button.disabled=true;input.disabled=true;
const report={total:files.length,processed:0,successful:[],alreadyPresent:[],failed:[]};const show=()=>{output.textContent=JSON.stringify(report,null,2);};show();
try{for(let offset=0;offset<files.length;){const batch=[];let bytes=0;while(offset<files.length&&batch.length<20&&(batch.length===0||bytes+files[offset].size<4*1024*1024)){const file=files[offset++];batch.push(file);bytes+=file.size;}
const body=new FormData();for(const file of batch)body.append('files',file,file.name);
try{const response=await fetch(location.pathname+location.search,{method:'POST',body,credentials:'same-origin',headers:{Accept:'application/json'}});const data=await response.json();if(!response.ok||!Array.isArray(data.results))throw new Error(data.code||'import_failed');
for(const item of data.results){if(item.status==='successful')report.successful.push(item.photoKey);else if(item.status==='already_present')report.alreadyPresent.push(item.photoKey);else report.failed.push(item);}}
catch{for(const file of batch)report.failed.push({filename:file.name,code:'batch_failed_retry_safe'});}report.processed+=batch.length;show();}}
finally{button.disabled=false;input.disabled=false;show();
const stored=new Set([...report.successful,...report.alreadyPresent]);
if(report.failed.length===0&&[...eligible].every(key=>stored.has(key))){verify.disabled=false;refreshResult.textContent='Gereed voor eenmalige controle.';}}});
verify.addEventListener('click',async()=>{
verify.disabled=true;refreshResult.textContent='Beeldtaak wordt gecontroleerd.';
try {
const response=await fetch(location.pathname+location.search+'&verify=1',{method:'POST',credentials:'same-origin',headers:{'Accept':'application/json'}});
const data=await response.json();
const result=response.ok&&data.result?.content?.[0]?.text;
refreshResult.textContent=result||JSON.stringify({outcome:'verification_failed'});
}catch{refreshResult.textContent=JSON.stringify({outcome:'verification_failed'});}
});
</script></body></html>`;
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  } });
}

/** Remove this module and its dispatch after the authorized one-time upload is complete. */
export async function handleRecipeImageBackfill(request: Request, env: PlannerEnv, userId: string): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== IMPORT_PATH) return null;
  if (request.method !== 'GET' && request.method !== 'POST') return json({ code: 'not_found' }, 404);
  const directGet = request.method === 'GET' && request.headers.get('sec-fetch-site') === 'none' && !request.headers.has('origin');
  if (!directGet && !isSameSite(request)) return json({ code: 'forbidden' }, 403);
  if (!env.DB) return json({ code: 'persistence_unavailable' }, 503);
  const planId = url.searchParams.get('plan');
  if (!planId || !/^[a-zA-Z0-9_-]{1,120}$/.test(planId)) return json({ code: 'not_found' }, 404);
  try {
    const data = (await readUserData(env.DB, userId)).data;
    const plan = data?.mealPlans.find((candidate) => candidate.id === planId);
    if (!data || !plan) return json({ code: 'not_found' }, 404);
    const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
    const eligible = new Map<string, EligibleRecipe>();
    for (const meal of plan.meals) {
      const recipe = recipes.get(meal.recipeId);
      const key = recipePhotoKey(recipe);
      if (key && recipe) eligible.set(key, { id: recipe.id, name: recipe.name });
    }
    if (request.method === 'GET' || url.searchParams.get('verify') === '1') {
      const stored = await readExactRecipeImageMetadata(env.DB, userId, [...eligible.keys()]);
      const allStored = eligible.size > 0 && [...eligible.keys()].every((key) => stored.get(key));
      if (request.method === 'GET') return importForm(eligible, allStored);
      if (!allStored) return json({ code: 'recipe_images_not_ready' }, 409);
      // Exercise the same bounded MCP tool under the authenticated plan owner's Site identity.
      const rpc = new Request(new URL('/mcp', url.origin), { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planner_refresh_images', arguments: { maxAttempts: 2 } } }) });
      return handlePlannerMcp(rpc, env, userId);
    }
    return await importImages(request, env.DB, userId, eligible);
  } catch { return json({ code: 'persistence_unavailable' }, 503); }
}
