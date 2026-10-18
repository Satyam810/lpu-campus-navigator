/**
 * Health check (spec §13), run every 30 minutes by GitHub Actions for each
 * Supabase project:
 *  1. database: calls `health_check()` with the publishable key. A real query,
 *     which also keeps free Supabase projects from pausing.
 *  2. manifest: the site's /packs/pack-manifest.json matches the live version.
 *  3. pack: the pack file matches the manifest checksum and the pack schema.
 *  4. cache_headers: manifest never cached, pack immutable.
 */
import { CACHE_CONTROL } from '../core/pack/cache-policy';
import { checkSchemaVersion } from '../core/pack/compat';
import { campusPackSchema, packManifestSchema, type PackManifest } from '../core/pack/schema';

export interface HealthTarget {
  name: string;
  supabaseUrl: string;
  publishableKey: string;
  /** The website that serves /packs/* (Cloudflare). Optional: without it only the database is checked. */
  siteUrl?: string | undefined;
}

export interface HealthDeps {
  fetch(
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ): Promise<Response>;
  sha256Hex(bytes: Uint8Array): Promise<string>;
  gunzip(bytes: Uint8Array): Promise<Uint8Array>;
}

export interface HealthCheck {
  name: 'database' | 'manifest' | 'pack' | 'cache_headers';
  ok: boolean;
  detail: string;
}
export interface HealthResult {
  target: string;
  ok: boolean;
  checks: HealthCheck[];
}

export async function checkHealth(target: HealthTarget, deps: HealthDeps): Promise<HealthResult> {
  const checks: HealthCheck[] = [];
  const add = (name: HealthCheck['name'], ok: boolean, detail: string) =>
    checks.push({ name, ok, detail });
  const done = () => ({ target: target.name, ok: checks.every((c) => c.ok), checks });

  // 1. database
  let liveVersion: number | null;
  try {
    const res = await deps.fetch(`${target.supabaseUrl}/rest/v1/rpc/health_check`, {
      method: 'POST',
      headers: { apikey: target.publishableKey, 'content-type': 'application/json' },
      body: '{}',
    });
    const body = (await res.json()) as { ok?: boolean; liveVersion?: number | null };
    if (!res.ok || body.ok !== true) throw new Error(`status ${res.status}`);
    liveVersion = body.liveVersion ?? null;
    add('database', true, `reachable; live pack version ${liveVersion ?? 'none'}`);
  } catch (error) {
    add('database', false, `health_check failed: ${(error as Error).message}`);
    return done();
  }
  if (!target.siteUrl) return done();

  // 2. manifest
  let manifest: PackManifest;
  const manifestRes = await deps
    .fetch(`${target.siteUrl}/packs/pack-manifest.json`)
    .catch(() => undefined);
  if (liveVersion === null) {
    const ok = manifestRes?.status === 404;
    add(
      'manifest',
      ok,
      ok
        ? 'nothing published yet (real 404)'
        : `expected 404 before the first publish, got ${manifestRes?.status}`,
    );
    return done();
  }
  try {
    if (!manifestRes?.ok) throw new Error(`status ${manifestRes?.status ?? 'network error'}`);
    manifest = packManifestSchema.parse(await manifestRes.json());
    if (manifest.version !== liveVersion)
      throw new Error(`manifest says v${manifest.version}, database says v${liveVersion}`);
    add('manifest', true, `v${manifest.version}`);
  } catch (error) {
    add('manifest', false, (error as Error).message);
    return done();
  }

  // 3. pack
  const packRes = await deps
    .fetch(`${target.siteUrl}/packs/${manifest.file}`)
    .catch(() => undefined);
  try {
    if (!packRes?.ok) throw new Error(`status ${packRes?.status ?? 'network error'}`);
    const raw = new Uint8Array(await packRes.arrayBuffer());
    const json = raw[0] === 0x1f && raw[1] === 0x8b ? await deps.gunzip(raw) : raw;
    if ((await deps.sha256Hex(json)) !== manifest.sha256)
      throw new Error('checksum does not match the manifest');
    const pack = campusPackSchema.parse(JSON.parse(new TextDecoder().decode(json)));
    if (checkSchemaVersion(pack.schemaVersion) !== 'ok')
      throw new Error(`unsupported schema ${pack.schemaVersion}`);
    add('pack', true, `${manifest.file} valid (${raw.byteLength} bytes)`);
  } catch (error) {
    add('pack', false, (error as Error).message);
  }

  // 4. cache headers
  const manifestCache = manifestRes.headers.get('cache-control');
  const packCache = packRes?.headers.get('cache-control');
  const headersOk = manifestCache === CACHE_CONTROL.manifest && packCache === CACHE_CONTROL.pack;
  add('cache_headers', headersOk, `manifest "${manifestCache}", pack "${packCache}"`);
  return done();
}
