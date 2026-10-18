import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../tests/fixtures/campus/fixture-campus';
import { CACHE_CONTROL } from '../core/pack/cache-policy';
import { checkHealth, type HealthDeps, type HealthTarget } from './health';

const target: HealthTarget = {
  name: 'staging',
  supabaseUrl: 'https://fixture-ref.supabase.co',
  publishableKey: 'sb_publishable_fixture',
  siteUrl: 'https://fixture.pages.dev',
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

interface Reply {
  status: number;
  body?: Uint8Array | string;
  headers?: Record<string, string>;
}
function world(overrides: Record<string, Reply | Error> = {}) {
  const pack = { ...fixtureCampus(), version: 3 };
  const json = new TextEncoder().encode(JSON.stringify(pack));
  const manifest = {
    schemaVersion: 1,
    version: 3,
    file: 'campus-pack-v3.json.gz',
    sha256: sha(json),
    sizeBytes: 100,
    publishedAt: '2026-10-19T10:00:00Z',
  };
  const routes: Record<string, Reply | Error> = {
    'POST https://fixture-ref.supabase.co/rest/v1/rpc/health_check': {
      status: 200,
      body: JSON.stringify({ ok: true, liveVersion: 3 }),
    },
    'GET https://fixture.pages.dev/packs/pack-manifest.json': {
      status: 200,
      body: JSON.stringify(manifest),
      headers: { 'cache-control': CACHE_CONTROL.manifest },
    },
    'GET https://fixture.pages.dev/packs/campus-pack-v3.json.gz': {
      status: 200,
      body: new Uint8Array(gzipSync(json)),
      headers: { 'cache-control': CACHE_CONTROL.pack },
    },
    ...overrides,
  };
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const deps: HealthDeps = {
    fetch: async (url, init) => {
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      const reply = routes[`${init?.method ?? 'GET'} ${url}`];
      if (reply instanceof Error) throw reply;
      if (!reply) return new Response('not found', { status: 404 });
      return new Response((reply.body ?? null) as BodyInit | null, {
        status: reply.status,
        headers: reply.headers ?? {},
      });
    },
    sha256Hex: async (b) => sha(b),
    gunzip: async (b) => new Uint8Array(gunzipSync(b)),
  };
  return { deps, calls, manifest };
}
const failed = (r: Awaited<ReturnType<typeof checkHealth>>) =>
  r.checks.filter((c) => !c.ok).map((c) => c.name);

describe('checkHealth', () => {
  it('passes when database, manifest, pack and headers are all right', async () => {
    const { deps } = world();
    const result = await checkHealth(target, deps);
    expect(failed(result)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('queries the Supabase database itself with the publishable key (keeps free projects active)', async () => {
    const { deps, calls } = world();
    await checkHealth(target, deps);
    const db = calls.find((c) => c.url.endsWith('/rest/v1/rpc/health_check'));
    expect(db?.headers.apikey).toBe('sb_publishable_fixture');
  });

  it('fails when the database cannot be reached', async () => {
    const { deps } = world({
      'POST https://fixture-ref.supabase.co/rest/v1/rpc/health_check': new TypeError(
        'fetch failed',
      ),
    });
    expect(failed(await checkHealth(target, deps))).toContain('database');
  });

  it('fails when the manifest is not the version the database says is live', async () => {
    const { deps } = world({
      'POST https://fixture-ref.supabase.co/rest/v1/rpc/health_check': {
        status: 200,
        body: JSON.stringify({ ok: true, liveVersion: 4 }),
      },
    });
    expect(failed(await checkHealth(target, deps))).toContain('manifest');
  });

  it('fails when the pack does not match the manifest checksum', async () => {
    const { deps } = world({
      'GET https://fixture.pages.dev/packs/campus-pack-v3.json.gz': {
        status: 200,
        body: new Uint8Array(gzipSync('{"tampered":true}')),
        headers: { 'cache-control': CACHE_CONTROL.pack },
      },
    });
    expect(failed(await checkHealth(target, deps))).toContain('pack');
  });

  it('fails when cache headers are wrong (a cached manifest would delay publishes and rollbacks)', async () => {
    const { deps, manifest } = world({});
    const { deps: bad } = world({
      'GET https://fixture.pages.dev/packs/pack-manifest.json': {
        status: 200,
        body: JSON.stringify(manifest),
        headers: { 'cache-control': 'public, max-age=86400' },
      },
    });
    expect(failed(await checkHealth(target, deps))).toEqual([]);
    expect(failed(await checkHealth(target, bad))).toContain('cache_headers');
  });

  it('nothing published yet: database reachable and manifest a real 404 is healthy', async () => {
    const { deps } = world({
      'POST https://fixture-ref.supabase.co/rest/v1/rpc/health_check': {
        status: 200,
        body: JSON.stringify({ ok: true, liveVersion: null }),
      },
      'GET https://fixture.pages.dev/packs/pack-manifest.json': { status: 404 },
    });
    const result = await checkHealth(target, deps);
    expect(result.ok).toBe(true);
    expect(result.checks.find((c) => c.name === 'manifest')?.detail).toMatch(/nothing published/i);
  });

  it('without a site URL, still checks the database', async () => {
    const { deps, calls } = world();
    const result = await checkHealth({ ...target, siteUrl: undefined }, deps);
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
