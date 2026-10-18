import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../../tests/fixtures/campus/fixture-campus';
import { campusPackFileName } from './cache-policy';
import { SUPPORTED_SCHEMA_VERSIONS } from './compat';
import {
  loadCampusPack,
  type HttpResponse,
  type PackLoaderDeps,
  type PackStore,
  type StoredPack,
} from './load';
import type { CampusPack, PackManifest } from './schema';

// ---------- test doubles ----------

const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const encoder = new TextEncoder();

function response(
  body: Uint8Array | string,
  { status = 200, contentType = 'application/octet-stream' } = {},
): HttpResponse {
  const bytes = typeof body === 'string' ? encoder.encode(body) : body;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

/** What Cloudflare Pages returns for a missing file in SPA mode. */
const SPA_FALLBACK = response('<!doctype html><html><body><div id="root"></div></body></html>', {
  contentType: 'text/html; charset=utf-8',
});

function publish(pack: CampusPack) {
  const json = encoder.encode(JSON.stringify(pack));
  const manifest: PackManifest = {
    schemaVersion: pack.schemaVersion,
    version: pack.version,
    file: campusPackFileName(pack.version),
    sha256: sha256Hex(json),
    sizeBytes: gzipSync(json).byteLength,
    publishedAt: '2026-10-18T10:00:00Z',
  };
  return { manifest, gz: new Uint8Array(gzipSync(json)), json };
}

function packVersion(version: number): CampusPack {
  return { ...fixtureCampus(), version };
}

class MemoryStore implements PackStore {
  writes = 0;
  constructor(
    public value?: StoredPack,
    private readonly failures: { read?: boolean; write?: boolean } = {},
  ) {}
  async read() {
    if (this.failures.read) throw new Error('storage unavailable');
    return this.value;
  }
  async write(value: StoredPack) {
    if (this.failures.write) throw new Error('quota exceeded');
    this.writes++;
    this.value = value;
  }
}

type Route = HttpResponse | Error;

function setup(routes: Record<string, Route>, store = new MemoryStore()) {
  const requested: string[] = [];
  const deps: PackLoaderDeps = {
    baseUrl: '/packs/',
    store,
    sha256Hex: async (b) => sha256Hex(b),
    gunzip: async (b) => new Uint8Array(gunzipSync(b)),
    fetch: async (url) => {
      requested.push(url);
      const route = routes[url];
      if (route === undefined) return response('not found', { status: 404 });
      if (route instanceof Error) throw route;
      return route;
    },
    now: () => new Date('2026-10-18T12:00:00Z'),
  };
  return { deps, store, requested };
}

function serve(published: ReturnType<typeof publish>): Record<string, Route> {
  return {
    '/packs/pack-manifest.json': response(JSON.stringify(published.manifest), {
      contentType: 'application/json',
    }),
    [`/packs/${published.manifest.file}`]: response(published.gz, {
      contentType: 'application/gzip',
    }),
  };
}

function cached(pack: CampusPack): MemoryStore {
  const { manifest } = publish(pack);
  return new MemoryStore({ pack, sha256: manifest.sha256, storedAt: '2026-10-17T00:00:00Z' });
}

const OFFLINE = new TypeError('Failed to fetch');

// ---------- tests ----------

describe('loadCampusPack: happy paths', () => {
  it('first visit online: downloads, verifies and saves the pack', async () => {
    const { deps, store } = setup(serve(publish(packVersion(1))));
    const result = await loadCampusPack(deps);
    expect(result).toMatchObject({ status: 'ready', source: 'network', savedForOffline: true });
    expect(result.status === 'ready' && result.pack.version).toBe(1);
    expect(store.value?.pack.version).toBe(1);
  });

  it('repeat visit with the same version: uses the saved pack without downloading it again', async () => {
    const { deps, requested } = setup(serve(publish(packVersion(1))), cached(packVersion(1)));
    const result = await loadCampusPack(deps);
    expect(result).toMatchObject({ status: 'ready', source: 'cache' });
    expect(result.status === 'ready' && result.problem).toBeUndefined();
    expect(requested).toEqual(['/packs/pack-manifest.json']);
  });

  it('new version published: replaces the saved pack', async () => {
    const { deps, store } = setup(serve(publish(packVersion(2))), cached(packVersion(1)));
    const result = await loadCampusPack(deps);
    expect(result).toMatchObject({ status: 'ready', source: 'network' });
    expect(store.value?.pack.version).toBe(2);
  });

  it('rollback (manifest points to an OLDER version): follows the manifest', async () => {
    const { deps, store } = setup(serve(publish(packVersion(3))), cached(packVersion(4)));
    await loadCampusPack(deps);
    expect(store.value?.pack.version).toBe(3);
  });

  it('works when the server already decompressed the pack in transit', async () => {
    const published = publish(packVersion(1));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = response(published.json, {
      contentType: 'application/json',
    });
    const result = await loadCampusPack(setup(routes).deps);
    expect(result).toMatchObject({ status: 'ready', source: 'network' });
  });
});

describe('loadCampusPack: no network', () => {
  it('first visit with no network: clearly unavailable', async () => {
    const result = await loadCampusPack(setup({ '/packs/pack-manifest.json': OFFLINE }).deps);
    expect(result).toEqual({ status: 'unavailable', problem: 'offline', refreshAppNeeded: false });
  });

  it('later visit with no network: keeps working from the saved pack', async () => {
    const { deps } = setup({ '/packs/pack-manifest.json': OFFLINE }, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      status: 'ready',
      source: 'cache',
      problem: 'offline',
    });
  });

  it('network drops between manifest and pack: keeps the saved pack', async () => {
    const published = publish(packVersion(2));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = OFFLINE;
    const { deps, store } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'offline' });
    expect(store.value?.pack.version).toBe(1);
  });

  it('server error on the manifest: falls back with a server_error problem', async () => {
    const { deps } = setup(
      { '/packs/pack-manifest.json': response('oops', { status: 503 }) },
      cached(packVersion(1)),
    );
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'server_error' });
  });
});

describe('loadCampusPack: bad updates keep the last good pack', () => {
  it('manifest missing (real 404)', async () => {
    const { deps } = setup({}, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      source: 'cache',
      problem: 'manifest_missing',
    });
  });

  it('manifest request answered with the app page (HTML, status 200)', async () => {
    const { deps } = setup({ '/packs/pack-manifest.json': SPA_FALLBACK }, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      source: 'cache',
      problem: 'manifest_invalid',
    });
  });

  it('HTML manifest on a first visit is "unavailable", never a crash', async () => {
    const result = await loadCampusPack(setup({ '/packs/pack-manifest.json': SPA_FALLBACK }).deps);
    expect(result).toMatchObject({ status: 'unavailable', problem: 'manifest_invalid' });
  });

  it('HTML manifest even when mislabelled as JSON', async () => {
    const routes = {
      '/packs/pack-manifest.json': response('<!doctype html><html></html>', {
        contentType: 'application/json',
      }),
    };
    expect(await loadCampusPack(setup(routes).deps)).toMatchObject({
      problem: 'manifest_invalid',
    });
  });

  it('manifest is JSON but not a valid manifest', async () => {
    const routes = {
      '/packs/pack-manifest.json': response('{"version":"two"}', {
        contentType: 'application/json',
      }),
    };
    expect(await loadCampusPack(setup(routes).deps)).toMatchObject({
      problem: 'manifest_invalid',
    });
  });

  it('pack file missing', async () => {
    const published = publish(packVersion(2));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = response('not found', { status: 404 });
    const { deps, store } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_missing' });
    expect(store.writes).toBe(0);
  });

  it('pack request answered with the app page', async () => {
    const published = publish(packVersion(2));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = SPA_FALLBACK;
    const { deps } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_corrupt' });
  });

  it('half-downloaded (truncated) pack', async () => {
    const published = publish(packVersion(2));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = response(
      published.gz.slice(0, published.gz.length / 2),
    );
    const { deps, store } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_corrupt' });
    expect(store.value?.pack.version).toBe(1);
  });

  it('checksum does not match (tampered or mixed-up file)', async () => {
    const published = publish(packVersion(2));
    published.manifest.sha256 = 'f'.repeat(64);
    const { deps, store } = setup(serve(published), cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      source: 'cache',
      problem: 'checksum_mismatch',
    });
    expect(store.value?.pack.version).toBe(1);
  });

  it('checksum matches but the content is not valid JSON', async () => {
    const bad = encoder.encode('{not json');
    const manifest: PackManifest = {
      schemaVersion: 1,
      version: 2,
      file: campusPackFileName(2),
      sha256: sha256Hex(bad),
      sizeBytes: 10,
      publishedAt: '2026-10-18T10:00:00Z',
    };
    const routes = serve({ manifest, gz: new Uint8Array(gzipSync(bad)), json: bad });
    const { deps } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_corrupt' });
  });

  it('pack fails the schema', async () => {
    const broken = packVersion(2) as unknown as Record<string, unknown>;
    delete broken.buildings;
    const { deps, store } = setup(
      serve(publish(broken as unknown as CampusPack)),
      cached(packVersion(1)),
    );
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_invalid' });
    expect(store.writes).toBe(0);
  });

  it('pack version differs from the manifest version', async () => {
    const published = publish(packVersion(2));
    const inner = publish(packVersion(5));
    const routes = serve(published);
    routes[`/packs/${published.manifest.file}`] = response(inner.gz);
    published.manifest.sha256 = inner.manifest.sha256;
    routes['/packs/pack-manifest.json'] = response(JSON.stringify(published.manifest));
    const { deps } = setup(routes, cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'pack_invalid' });
  });

  it('pack larger than the safety limit', async () => {
    const { deps } = setup(serve(publish(packVersion(2))), cached(packVersion(1)));
    deps.maxPackBytes = 100;
    expect(await loadCampusPack(deps)).toMatchObject({ source: 'cache', problem: 'too_large' });
  });
});

describe('loadCampusPack: schema compatibility (spec §12)', () => {
  const tooNew = SUPPORTED_SCHEMA_VERSIONS.max + 1;

  it('newer incompatible pack: keeps the last compatible pack and asks for an app refresh', async () => {
    const published = publish(packVersion(2));
    published.manifest.schemaVersion = tooNew;
    const { deps, requested } = setup(serve(published), cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      status: 'ready',
      source: 'cache',
      problem: 'schema_too_new',
      refreshAppNeeded: true,
    });
    expect(requested).toEqual(['/packs/pack-manifest.json']);
  });

  it('newer incompatible pack on a first visit: unavailable, refresh the app', async () => {
    const published = publish(packVersion(1));
    published.manifest.schemaVersion = tooNew;
    expect(await loadCampusPack(setup(serve(published)).deps)).toEqual({
      status: 'unavailable',
      problem: 'schema_too_new',
      refreshAppNeeded: true,
    });
  });

  it('schema version 0 (below every supported version) is an invalid manifest; keeps the saved pack', async () => {
    const published = publish(packVersion(2));
    published.manifest.schemaVersion = 0;
    const { deps } = setup(serve(published), cached(packVersion(1)));
    expect(await loadCampusPack(deps)).toMatchObject({
      source: 'cache',
      problem: 'manifest_invalid',
      refreshAppNeeded: false,
    });
  });

  it('ignores a saved pack this app version can no longer read', async () => {
    const old = packVersion(1) as unknown as Record<string, unknown>;
    delete old.places;
    const store = new MemoryStore({
      pack: old as unknown as CampusPack,
      sha256: 'a'.repeat(64),
      storedAt: '2026-01-01T00:00:00Z',
    });
    const result = await loadCampusPack(
      setup({ '/packs/pack-manifest.json': OFFLINE }, store).deps,
    );
    expect(result).toMatchObject({ status: 'unavailable', problem: 'offline' });
  });
});

describe('loadCampusPack: storage failures', () => {
  it('cannot read storage: behaves like a first visit', async () => {
    const store = new MemoryStore(undefined, { read: true });
    const result = await loadCampusPack(setup(serve(publish(packVersion(1))), store).deps);
    expect(result).toMatchObject({ status: 'ready', source: 'network' });
  });

  it('cannot write storage (full): still shows the map, reports it is not saved offline', async () => {
    const store = new MemoryStore(undefined, { write: true });
    const result = await loadCampusPack(setup(serve(publish(packVersion(1))), store).deps);
    expect(result).toMatchObject({ status: 'ready', source: 'network', savedForOffline: false });
  });

  it('saves when the pack was stored', async () => {
    const { deps, store } = setup(serve(publish(packVersion(1))));
    await loadCampusPack(deps);
    expect(store.value?.storedAt).toBe('2026-10-18T12:00:00.000Z');
  });
});
