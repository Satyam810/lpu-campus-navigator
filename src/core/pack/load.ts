/**
 * Loads the campus pack safely (spec §11 publishing, §12 offline and compatibility).
 *
 * 1. Read the small manifest: which pack version is current, and its SHA-256.
 * 2. If the saved pack already matches, use it (no download).
 * 3. Otherwise download the pack, check size, decompress, check the SHA-256,
 *    parse and validate it, and only then save it as the new "last good" pack.
 *
 * Any failure keeps the last good pack. With no saved pack the result is a
 * clear "unavailable", never a crash. Users always get a complete old pack or
 * a complete new one.
 *
 * Everything platform-specific (HTTP, storage, hashing, gzip) is passed in, so
 * this runs unchanged in the browser, in Node tests and on the server.
 */
import { checkSchemaVersion } from './compat';
import { campusPackSchema, packManifestSchema, type CampusPack, type PackManifest } from './schema';

/** The subset of a fetch() Response that the loader needs. */
export interface HttpResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface StoredPack {
  pack: CampusPack;
  /** SHA-256 of the pack JSON, as listed in the manifest it came from. */
  sha256: string;
  storedAt: string;
}

/** Where the last good pack is kept (IndexedDB in the app, memory in tests). */
export interface PackStore {
  read(): Promise<StoredPack | undefined>;
  write(value: StoredPack): Promise<void>;
}

export interface PackLoaderDeps {
  /** Base URL of the pack folder, ending in "/", e.g. "/packs/". */
  baseUrl: string;
  fetch(url: string): Promise<HttpResponse>;
  store: PackStore;
  sha256Hex(bytes: Uint8Array): Promise<string>;
  gunzip(bytes: Uint8Array): Promise<Uint8Array>;
  now(): Date;
  /** Safety limit on downloaded and decompressed size. Default 20 MB. */
  maxPackBytes?: number;
}

export type PackProblem =
  | 'offline'
  | 'server_error'
  | 'manifest_missing'
  | 'manifest_invalid'
  | 'pack_missing'
  | 'pack_corrupt'
  | 'checksum_mismatch'
  | 'pack_invalid'
  | 'too_large'
  | 'schema_too_new'
  | 'schema_too_old';

export type PackLoadResult =
  | {
      status: 'ready';
      pack: CampusPack;
      source: 'network';
      /** False when the pack could not be saved (e.g. storage full): it won't work offline. */
      savedForOffline: boolean;
      refreshAppNeeded: false;
    }
  | {
      status: 'ready';
      pack: CampusPack;
      source: 'cache';
      /** Why the saved pack is used instead of a fresh one (undefined = it is already current). */
      problem?: PackProblem;
      refreshAppNeeded: boolean;
    }
  | { status: 'unavailable'; problem: PackProblem; refreshAppNeeded: boolean };

export const MANIFEST_FILE = 'pack-manifest.json';
const DEFAULT_MAX_PACK_BYTES = 20 * 1024 * 1024;

/** Thrown inside the loader to stop at the first problem; never escapes it. */
class LoadFailure extends Error {
  constructor(readonly problem: PackProblem) {
    super(problem);
  }
}

export async function loadCampusPack(deps: PackLoaderDeps): Promise<PackLoadResult> {
  const saved = await readSaved(deps.store);
  try {
    const manifest = await fetchManifest(deps);

    const compat = checkSchemaVersion(manifest.schemaVersion);
    if (compat !== 'ok') {
      return fallback(saved, compat === 'too_new' ? 'schema_too_new' : 'schema_too_old');
    }

    if (saved && saved.pack.version === manifest.version && saved.sha256 === manifest.sha256) {
      return { status: 'ready', pack: saved.pack, source: 'cache', refreshAppNeeded: false };
    }

    const pack = await fetchPack(deps, manifest);
    const savedForOffline = await deps.store
      .write({ pack, sha256: manifest.sha256, storedAt: deps.now().toISOString() })
      .then(
        () => true,
        () => false,
      );
    return { status: 'ready', pack, source: 'network', savedForOffline, refreshAppNeeded: false };
  } catch (error) {
    if (error instanceof LoadFailure) return fallback(saved, error.problem);
    throw error;
  }
}

function fallback(saved: StoredPack | undefined, problem: PackProblem): PackLoadResult {
  const refreshAppNeeded = problem === 'schema_too_new';
  return saved
    ? { status: 'ready', pack: saved.pack, source: 'cache', problem, refreshAppNeeded }
    : { status: 'unavailable', problem, refreshAppNeeded };
}

/** The saved pack, if it exists and this app version can still read it. */
async function readSaved(store: PackStore): Promise<StoredPack | undefined> {
  let saved: StoredPack | undefined;
  try {
    saved = await store.read();
  } catch {
    return undefined;
  }
  if (!saved) return undefined;
  const parsed = campusPackSchema.safeParse(saved.pack);
  if (!parsed.success || checkSchemaVersion(parsed.data.schemaVersion) !== 'ok') return undefined;
  return { ...saved, pack: parsed.data };
}

async function get(deps: PackLoaderDeps, url: string, missing: PackProblem): Promise<HttpResponse> {
  let res: HttpResponse;
  try {
    res = await deps.fetch(url);
  } catch {
    throw new LoadFailure('offline');
  }
  if (res.status === 404 || res.status === 410) throw new LoadFailure(missing);
  if (!res.ok) throw new LoadFailure('server_error');
  return res;
}

async function readBytes(res: HttpResponse, maxBytes: number): Promise<Uint8Array> {
  const length = Number(res.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) throw new LoadFailure('too_large');
  let buffer: ArrayBuffer;
  try {
    buffer = await res.arrayBuffer();
  } catch {
    throw new LoadFailure('offline'); // connection dropped mid-download
  }
  if (buffer.byteLength > maxBytes) throw new LoadFailure('too_large');
  return new Uint8Array(buffer);
}

/**
 * An HTML page where data was expected: the host served its app page for a
 * missing file. Backup check; data paths should return a real 404.
 */
function isHtml(res: HttpResponse, bytes: Uint8Array): boolean {
  if ((res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) return true;
  const start = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
  return start.startsWith('<!doctype') || start.startsWith('<html');
}

function parseJson(bytes: Uint8Array, problem: PackProblem): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new LoadFailure(problem);
  }
}

async function fetchManifest(deps: PackLoaderDeps): Promise<PackManifest> {
  const res = await get(deps, `${deps.baseUrl}${MANIFEST_FILE}`, 'manifest_missing');
  const bytes = await readBytes(res, 64 * 1024);
  if (isHtml(res, bytes)) throw new LoadFailure('manifest_invalid');
  const parsed = packManifestSchema.safeParse(parseJson(bytes, 'manifest_invalid'));
  if (!parsed.success) throw new LoadFailure('manifest_invalid');
  return parsed.data;
}

const isGzip = (b: Uint8Array) => b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b;

async function fetchPack(deps: PackLoaderDeps, manifest: PackManifest): Promise<CampusPack> {
  const maxBytes = deps.maxPackBytes ?? DEFAULT_MAX_PACK_BYTES;
  const res = await get(deps, `${deps.baseUrl}${manifest.file}`, 'pack_missing');
  const raw = await readBytes(res, maxBytes);
  if (isHtml(res, raw)) throw new LoadFailure('pack_corrupt');

  // The host may already have decompressed it in transit (Content-Encoding: gzip).
  let json = raw;
  if (isGzip(raw)) {
    try {
      json = await deps.gunzip(raw);
    } catch {
      throw new LoadFailure('pack_corrupt');
    }
  }
  if (json.byteLength > maxBytes) throw new LoadFailure('too_large');

  if ((await deps.sha256Hex(json)) !== manifest.sha256) throw new LoadFailure('checksum_mismatch');

  const parsed = campusPackSchema.safeParse(parseJson(json, 'pack_corrupt'));
  if (!parsed.success) throw new LoadFailure('pack_invalid');
  const pack = parsed.data;
  if (pack.version !== manifest.version || pack.schemaVersion !== manifest.schemaVersion) {
    throw new LoadFailure('pack_invalid');
  }
  return pack;
}
