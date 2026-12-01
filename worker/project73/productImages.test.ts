import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaBucket } from '../media';
import { ensureCulinaryProductsSchema } from './culinaryProducts';
import { resetRateLimits } from './http';
import { handlePlanner } from './plannerRoutes';
import { deleteProject73Data, handleProject73 } from './routes';
import { createSqliteD1 } from './testing/sqliteD1';
import { handleProductImages, MAX_PRODUCT_IMAGE_BATCH_BYTES, MAX_PRODUCT_IMAGE_BYTES } from './productImages';

const origin = 'https://project75.example';
const base = `${origin}/api/planner/culinary/product-images`;
const jpg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217]);
const file = (name = '100.jpg', bytes = jpg, type = 'image/jpeg') => new File([bytes], name, { type });

function bucket() {
  const objects = new Map<string, { bytes: Uint8Array; options: Parameters<MediaBucket['put']>[2] }>();
  const etags = new Map<string, string>();
  let version = 0;
  const media: MediaBucket = {
    async put(key, bytes, options) {
      const ifMatch = options?.onlyIf?.get('If-Match');
      if (ifMatch ? ifMatch !== etags.get(key) : objects.has(key)) return null;
      if (!ifMatch) expect(options?.onlyIf?.get('If-None-Match')).toBe('*');
      objects.set(key, { bytes: new Uint8Array(bytes), options });
      etags.set(key, `"${++version}"`);
      return { key };
    },
    async head(key) {
      const object = objects.get(key);
      return object ? { httpEtag: etags.get(key)!, customMetadata: object.options?.customMetadata } : null;
    },
    async get(key) {
      const object = objects.get(key);
      return object ? { body: new Response(object.bytes).body!, size: object.bytes.length, httpMetadata: object.options?.httpMetadata, customMetadata: object.options?.customMetadata } : null;
    },
    async delete(keys) {
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        objects.delete(key);
        etags.delete(key);
      }
    },
  };
  return { media, objects };
}

async function fixture() {
  const db = createSqliteD1();
  await ensureCulinaryProductsSchema(db);
  for (const [user, id] of [['one', '100'], ['one', '200'], ['two', '100'], ['two', '300']]) {
    db.raw.prepare('INSERT INTO project73_culinary_products(user_id, product_id, name, normalized_name, payload, updated_at) VALUES(?,?,?,?,?,?)').run(user, id, 'Product', 'product', '{}', '2026-12-01');
  }
  return { DB: db, MEDIA: bucket().media, db };
}

function upload(files: File[], headers?: HeadersInit) {
  const body = new FormData();
  for (const item of files) body.append('files', item, item.name);
  return new Request(`${base}/import`, { method: 'POST', headers: { Origin: origin, ...headers }, body });
}

beforeEach(() => { resetRateLimits(); vi.restoreAllMocks(); });

describe('one-time private product illustration import', () => {
  it('requires authentication and same-origin requests for images and the unlinked importer', async () => {
    const env = await fixture();
    for (const request of [new Request(`${base}/100`), new Request(`${base}/import`), upload([file()])]) {
      expect((await handlePlanner(request, env, null))?.status).toBe(401);
    }
    expect((await handleProductImages(upload([file()], { Origin: 'https://elsewhere.example' }), env, 'one'))?.status).toBe(403);
    expect((await handleProductImages(new Request(`${base}/100`, { headers: { 'Sec-Fetch-Site': 'same-site' } }), env, 'one'))?.status).toBe(403);
    expect((await handleProductImages(new Request(`${base}/100`), { DB: env.DB }, 'one'))?.status).toBe(503);
  });

  it('stores JPEG bytes per account and serves private bytes independently of Picnic image settings', async () => {
    const env = await fixture();
    const storage = bucket(); env.MEDIA = storage.media;
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no provider calls'));
    const response = await handlePlanner(upload([file()]), env, 'one');
    expect(await response!.json()).toMatchObject({ ok: true, successful: ['100'], alreadyPresent: [], failed: [] });
    expect([...storage.objects.keys()][0]).toMatch(/^product-illustrations\/v1\/[a-f0-9]{64}\/100\.jpg$/);
    expect([...storage.objects.keys()][0]).not.toContain('/one/');
    const image = await handlePlanner(new Request(`${base}/100`), env, 'one');
    expect(image?.status).toBe(200);
    expect(image?.headers.get('Content-Type')).toBe('image/jpeg');
    expect(image?.headers.get('Cache-Control')).toBe('private, no-store');
    expect(image?.headers.get('Vary')).toBe('Cookie, Authorization');
    expect(image?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(new Uint8Array(await image!.arrayBuffer())).toEqual(jpg);
    expect((await handlePlanner(new Request(`${base}/100`), env, 'two'))?.status).toBe(404);
    expect((await handlePlanner(new Request(`${base}/200`), env, 'one'))?.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('retains the first copy on retries and concurrent duplicate imports', async () => {
    const env = await fixture();
    const different = Uint8Array.from([255, 216, 255, 225, 1, 2, 255, 217]);
    const responses = await Promise.all([handleProductImages(upload([file()]), env, 'one'), handleProductImages(upload([file('100.jpg', different)]), env, 'one')]);
    const bodies = await Promise.all(responses.map((response) => response!.json()));
    expect(bodies.flatMap((body) => body.successful)).toEqual(['100']);
    expect(bodies.flatMap((body) => body.alreadyPresent)).toEqual(['100']);
    const retry = await handleProductImages(upload([file('100.jpg', different)]), env, 'one');
    expect(await retry!.json()).toMatchObject({ alreadyPresent: ['100'], successful: [] });
    const image = await handleProductImages(new Request(`${base}/100`), env, 'one');
    expect(new Uint8Array(await image!.arrayBuffer())).toEqual(jpg);
  });

  it('reports per-file validation failures without preventing valid known products', async () => {
    const env = await fixture();
    const response = await handleProductImages(upload([
      file(), file('300.jpg'), file('bad.name.jpg'), file('200.jpg', new TextEncoder().encode('<html>bad</html>')),
      file('200.jpg', jpg, 'image/png'), file('200.jpg', new Uint8Array(MAX_PRODUCT_IMAGE_BYTES + 1)),
    ]), env, 'one');
    const result = await response!.json();
    expect(result.successful).toEqual(['100']);
    expect(result.failed.map((item: { code: string }) => item.code)).toEqual(['unknown_product', 'invalid_filename', 'invalid_jpeg', 'unsupported_image', 'invalid_image_size']);
    expect((await handleProductImages(new Request(`${base}/200`), env, 'one'))?.status).toBe(404);
  });

  it('updates only an existing same-account image when an explicit correction is uploaded', async () => {
    const env = await fixture();
    const corrected = Uint8Array.from([255, 216, 255, 225, 2, 1, 255, 217]);
    await handleProductImages(upload([file()]), env, 'one');
    const otherAccount = await handleProductImages(upload([file('100.corrected.jpg', corrected)]), env, 'two');
    expect(await otherAccount!.json()).toMatchObject({ failed: [{ code: 'no_ai_image_to_correct' }] });
    const scheduled = await handleProductImages(upload([file('100.corrected.jpg', corrected)]), env, 'one');
    expect(await scheduled!.json()).toMatchObject({ successful: ['100'], failed: [] });
    const updated = await handleProductImages(new Request(`${base}/100`), env, 'one');
    expect(new Uint8Array(await updated!.arrayBuffer())).toEqual(corrected);
  });

  it('bounds total bytes even without Content-Length and bounds file count', async () => {
    const env = await fixture();
    const tooMany = await handleProductImages(upload(Array.from({ length: 21 }, () => file())), env, 'one');
    expect(tooMany?.status).toBe(400);
    const oversized = new Request(`${base}/import`, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=test', Origin: origin }, body: new Uint8Array(MAX_PRODUCT_IMAGE_BATCH_BYTES + 1) });
    expect(oversized.headers.has('content-length')).toBe(false);
    expect((await handleProductImages(oversized, env, 'one'))?.status).toBe(413);
    const declared = new Request(`${base}/import`, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=test', 'Content-Length': String(MAX_PRODUCT_IMAGE_BATCH_BYTES + 1), Origin: origin }, body: 'x' });
    expect((await handleProductImages(declared, env, 'one'))?.status).toBe(413);
  });

  it('provides a nonce-protected, explicit-submit form with chunked imports and an overall report', async () => {
    const env = await fixture();
    const response = await handleProductImages(new Request(`${base}/import`, { headers: { 'Sec-Fetch-Site': 'none' } }), env, 'one');
    expect(response?.status).toBe(200);
    const csp = response!.headers.get('Content-Security-Policy')!;
    const html = await response!.text();
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)![1];
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain(`<style nonce="${nonce}">`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(html).toContain('batch.length<20');
    expect(html).toContain('alreadyPresent');
    expect(html).toContain("form.addEventListener('submit'");
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('keeps illustrations after Picnic disconnect and deletes only this account during full deletion', async () => {
    const env = await fixture();
    const storage = bucket(); env.MEDIA = storage.media;
    await handleProductImages(upload([file()]), env, 'one');
    await handleProductImages(upload([file()]), env, 'two');
    await handleProject73(new Request(`${origin}/api/picnic/disconnect`, { method: 'POST', headers: { Origin: origin } }), env, {}, 'one');
    expect((await handleProductImages(new Request(`${base}/100`), env, 'one'))?.status).toBe(200);
    await deleteProject73Data(new Request(`${origin}/api/account`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'VERWIJDER' }) }), env, {}, 'one');
    expect(storage.objects.size).toBe(1);
    expect((await handleProductImages(new Request(`${base}/100`), env, 'one'))?.status).toBe(404);
    expect((await handleProductImages(new Request(`${base}/100`), env, 'two'))?.status).toBe(200);
  });
});
