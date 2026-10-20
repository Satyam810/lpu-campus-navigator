import { describe, expect, it } from 'vitest';
import { CACHE_CONTROL } from '../core/pack/cache-policy';
import { proxyPack } from './pack-proxy';

const env = { SUPABASE_URL: 'https://fixture-ref.supabase.co' };
function upstream(reply: Response | Error) {
  const calls: string[] = [];
  const fetchImpl = async (url: string) => {
    calls.push(url);
    if (reply instanceof Error) throw reply;
    return reply.clone();
  };
  return { calls, fetchImpl };
}
const get = (path: string) => new Request(`https://lpu-campus-navigator.pages.dev${path}`);

describe('proxyPack (/packs/* on Cloudflare -> Supabase Storage)', () => {
  it('serves the manifest from the public packs bucket, never cached', async () => {
    const { calls, fetchImpl } = upstream(new Response('{"version":1}', { status: 200 }));
    const res = await proxyPack(get('/packs/pack-manifest.json'), env, fetchImpl);
    expect(calls).toEqual([
      'https://fixture-ref.supabase.co/storage/v1/object/public/packs/pack-manifest.json',
    ]);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.manifest);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.text()).toBe('{"version":1}');
  });

  it('serves pack files as immutable', async () => {
    const { fetchImpl } = upstream(new Response(new Uint8Array([0x1f, 0x8b]), { status: 200 }));
    const res = await proxyPack(get('/packs/campus-pack-v12.json.gz'), env, fetchImpl);
    expect(res.headers.get('cache-control')).toBe(CACHE_CONTROL.pack);
    expect(res.headers.get('content-type')).toBe('application/gzip');
  });

  it.each([
    '/packs/',
    '/packs/secret.txt',
    '/packs/..%2F..%2Fauth',
    '/packs/campus-pack-v1.json.gz/x',
    '/packs/campus-pack-vX.json.gz',
  ])('refuses %s with a real 404, without asking Supabase', async (path) => {
    const { calls, fetchImpl } = upstream(new Response('x'));
    const res = await proxyPack(get(path), env, fetchImpl);
    expect(res.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('a missing file in storage is a real 404', async () => {
    for (const status of [400, 404]) {
      const { fetchImpl } = upstream(new Response('{"error":"not_found"}', { status }));
      expect((await proxyPack(get('/packs/pack-manifest.json'), env, fetchImpl)).status).toBe(404);
    }
  });

  it('storage trouble is a 502, so the app keeps its saved pack', async () => {
    const down = upstream(new Response('oops', { status: 503 }));
    expect((await proxyPack(get('/packs/pack-manifest.json'), env, down.fetchImpl)).status).toBe(
      502,
    );
    const offline = upstream(new TypeError('fetch failed'));
    expect((await proxyPack(get('/packs/pack-manifest.json'), env, offline.fetchImpl)).status).toBe(
      502,
    );
  });

  it('not configured yet (no SUPABASE_URL): a real 404, same as "nothing published"', async () => {
    const { calls, fetchImpl } = upstream(new Response('x'));
    const res = await proxyPack(get('/packs/pack-manifest.json'), {}, fetchImpl);
    expect(res.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('says whether SUPABASE_URL is configured (x-pack-proxy), so setup can be checked from outside', async () => {
    const { fetchImpl } = upstream(new Response('{}', { status: 200 }));
    expect(
      (await proxyPack(get('/packs/pack-manifest.json'), env, fetchImpl)).headers.get(
        'x-pack-proxy',
      ),
    ).toBe('configured');
    expect(
      (await proxyPack(get('/packs/pack-manifest.json'), {}, fetchImpl)).headers.get(
        'x-pack-proxy',
      ),
    ).toBe('not-configured');
  });

  it('sends no referrer and forbids content sniffing', async () => {
    const { fetchImpl } = upstream(new Response('{}', { status: 200 }));
    const res = await proxyPack(get('/packs/pack-manifest.json'), env, fetchImpl);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
