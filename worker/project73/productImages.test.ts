import { describe, expect, it, vi } from 'vitest';
import type { MediaBucket, MediaObjectBody } from '../media';
import { sha256Hex } from './crypto';
import { ensureCulinaryProductsSchema } from './culinaryProducts';
import { handlePlanner } from './plannerRoutes';
import { deleteProject73Data } from './routes';
import { createSqliteD1 } from './testing/sqliteD1';
import { deleteProductImages } from './productImages';

const origin = 'https://project75.example';
const base = `${origin}/api/planner/culinary/product-images`;
const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217]);

async function fixture() {
  const db = createSqliteD1();
  await ensureCulinaryProductsSchema(db);
  for (const [user, id] of [['one', '100'], ['one', '200'], ['two', '100']]) {
    db.raw.prepare('INSERT INTO project73_culinary_products(user_id, product_id, name, normalized_name, payload, updated_at) VALUES(?,?,?,?,?,?)')
      .run(user, id, 'Product', 'product', '{}', '2026-12-01');
  }
  const keys = new Map([
    ['one', `product-illustrations/v1/${await sha256Hex('one')}/100.jpg`],
    ['two', `product-illustrations/v1/${await sha256Hex('two')}/100.jpg`],
  ]);
  const images = new Set([keys.get('one')!]);
  const media: MediaBucket = {
    put: vi.fn(),
    async get(key): Promise<MediaObjectBody | null> {
      return images.has(key) ? {
        body: new Response(jpeg).body!,
        size: jpeg.byteLength,
        httpMetadata: { contentType: 'image/jpeg' },
        customMetadata: { kind: 'ai_illustration' },
      } : null;
    },
    async delete(removed) {
      for (const key of typeof removed === 'string' ? [removed] : removed) images.delete(key);
    },
    list: vi.fn(async ({ prefix, cursor }) => {
      // Small pages deliberately exercise pagination even though limit=1000 was requested.
      const remaining = [...images].filter((key) => key.startsWith(prefix) && (!cursor || key > cursor)).sort();
      const objects = remaining.slice(0, 2).map((key) => ({ key }));
      return { objects, truncated: remaining.length > objects.length, ...(remaining.length > objects.length ? { cursor: objects.at(-1)!.key } : {}) };
    }),
  };
  return { env: { DB: db, MEDIA: media }, images, keys };
}

describe('private Picnic product illustrations', () => {
  it('uses the signed-in account and blocks cross-site and upload requests', async () => {
    const { env } = await fixture();
    expect((await handlePlanner(new Request(`${base}/100`), env, null))?.status).toBe(401);
    expect((await handlePlanner(new Request(`${base}/100`, { headers: { 'Sec-Fetch-Site': 'same-site' } }), env, 'one'))?.status).toBe(403);
    expect((await handlePlanner(new Request(`${base}/import`, { method: 'POST' }), env, 'one'))?.status).toBe(404);
    expect(env.MEDIA.put).not.toHaveBeenCalled();
  });

  it('serves the recorded JPEG for the owner and keeps a same-SKU visitor isolated', async () => {
    const { env } = await fixture();
    const response = await handlePlanner(new Request(`${base}/100`), env, 'one');
    expect(response?.status).toBe(200);
    expect(response?.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(new Uint8Array(await response!.arrayBuffer())).toEqual(jpeg);
    expect((await handlePlanner(new Request(`${base}/100`), env, 'two'))?.status).toBe(404);
    expect((await handlePlanner(new Request(`${base}/200`), env, 'one'))?.status).toBe(404);
  });

  it('serves a plan-only SKU from the account prefix without any database dependency', async () => {
    const { env, images } = await fixture();
    const prefix = `product-illustrations/v1/${await sha256Hex('one')}/`;
    images.add(`${prefix}plan-only-sku.jpg`);
    expect(env.DB.raw.prepare('SELECT product_id FROM project73_culinary_products WHERE user_id = ? AND product_id = ?').get('one', 'plan-only-sku')).toBeUndefined();
    const response = await handlePlanner(new Request(`${base}/plan-only-sku`), { MEDIA: env.MEDIA }, 'one');
    expect(response?.status).toBe(200);
    expect(new Uint8Array(await response!.arrayBuffer())).toEqual(jpeg);
    expect((await handlePlanner(new Request(`${base}/plan-only-sku?userId=one`), { MEDIA: env.MEDIA }, 'two'))?.status).toBe(404);
  });

  it.each([
    { httpMetadata: { contentType: 'image/png' } },
    { customMetadata: { kind: 'progress_photo' } },
    { customMetadata: {} },
    { size: 1024 * 1024 + 1 },
    { size: Number.NaN },
  ])('does not serve an object with invalid image metadata: %j', async (invalid) => {
    const { env } = await fixture();
    env.MEDIA.get = vi.fn(async () => ({ body: new Response(jpeg).body!, size: jpeg.byteLength, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { kind: 'ai_illustration' }, ...invalid }));
    expect((await handlePlanner(new Request(`${base}/100`), { MEDIA: env.MEDIA }, 'one'))?.status).toBe(404);
  });

  it('rejects invalid IDs before reading storage', async () => {
    const { env } = await fixture();
    const get = vi.spyOn(env.MEDIA, 'get');
    for (const id of ['100%2F200', '100.jpg', '_hidden', 'x'.repeat(121)]) {
      expect((await handlePlanner(new Request(`${base}/${id}`), env, 'one'))?.status).toBe(404);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('cleans up only the account being deleted', async () => {
    const { env, images, keys } = await fixture();
    const prefix = `product-illustrations/v1/${await sha256Hex('one')}/`;
    const retained = [keys.get('two')!, 'progress-photos/one/body.jpg', `unrelated/${prefix}keep.jpg`];
    for (const key of [...retained, `${prefix}plan-only-sku.jpg`, `${prefix}another-plan-only.jpg`, `${prefix}third-plan-only.jpg`]) images.add(key);
    await deleteProject73Data(new Request(`${origin}/api/account`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'VERWIJDER' }),
    }), env, {}, 'one');
    expect([...images].sort()).toEqual(retained.sort());
    expect(env.MEDIA.list).toHaveBeenCalledTimes(2);
    for (const [options] of vi.mocked(env.MEDIA.list).mock.calls) expect(options).toMatchObject({ prefix, limit: 1000 });
  });

  it('bounds deletes to 1000 keys and ignores any key outside the exact account prefix', async () => {
    const { env } = await fixture();
    const prefix = `product-illustrations/v1/${await sha256Hex('one')}/`;
    const keys = Array.from({ length: 1001 }, (_, index) => `${prefix}p${index}.jpg`);
    env.MEDIA.list = vi.fn(async () => ({ objects: [...keys, 'progress-photos/one/keep.jpg'].map((key) => ({ key })), truncated: false }));
    env.MEDIA.delete = vi.fn(async () => undefined);
    await deleteProductImages(env.MEDIA, 'one');
    expect(env.MEDIA.delete).toHaveBeenCalledTimes(2);
    expect(vi.mocked(env.MEDIA.delete).mock.calls.map(([batch]) => batch.length)).toEqual([1000, 1]);
    expect(vi.mocked(env.MEDIA.delete).mock.calls.flatMap(([batch]) => batch)).toEqual(keys);
  });

  it('does not report an incomplete cleanup as successful when continuation cannot advance', async () => {
    const { env } = await fixture();
    env.MEDIA.list = vi.fn(async () => ({ objects: [], truncated: true, cursor: 'repeated-cursor' }));
    await expect(deleteProductImages(env.MEDIA, 'one')).rejects.toThrow('continuation cursor');
    expect(env.MEDIA.list).toHaveBeenCalledTimes(2);
  });
});
