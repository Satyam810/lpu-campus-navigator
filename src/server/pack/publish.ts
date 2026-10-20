/**
 * Safe publishing and rollback (spec §11; plan non-negotiable 4).
 *
 * Publish:
 *  1. Build the pack from the database and validate it (core/validate, the
 *     same code the admin tools use). Any error: refuse, write nothing.
 *  2. Upload the immutable `campus-pack-v{N}.json.gz` (never overwritten).
 *     An orphaned file from a failed publish is harmless: nothing points to it.
 *  3. In ONE database transaction: mark the old version "previous", insert
 *     the new "live" version and the audit entry, then switch
 *     `pack-manifest.json`. If the manifest upload fails, the transaction
 *     rolls back, so the database and the manifest never disagree.
 * Clients only follow the manifest, so they get the old complete pack or the
 * new complete pack, never a partial one.
 *
 * Rollback: point the manifest at an earlier version (same transaction rule).
 */
import { CACHE_CONTROL, campusPackFileName } from '../../core/pack/cache-policy';
import { MANIFEST_FILE } from '../../core/pack/load';
import type { CampusPack, PackManifest } from '../../core/pack/schema';
import { validatePack, type ValidationIssue } from '../../core/validate/validate';
import type { SqlClient } from '../import-osm/apply';
import { buildPackFromDatabase } from './build';
import { summarizeChanges, type ChangeSummary } from './summary';

export interface PackStorage {
  exists(path: string): Promise<boolean>;
  upload(
    path: string,
    bytes: Uint8Array,
    options: { contentType: string; cacheControl: string; upsert: boolean },
  ): Promise<void>;
  download(path: string): Promise<Uint8Array | undefined>;
}

export interface Database extends SqlClient {
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
}

export interface PublishDeps {
  db: Database;
  storage: PackStorage;
  gzip(bytes: Uint8Array): Promise<Uint8Array>;
  gunzip?(bytes: Uint8Array): Promise<Uint8Array>;
  sha256Hex(bytes: Uint8Array): Promise<string>;
  now(): Date;
}

export type PublishResult =
  | {
      ok: true;
      version: number;
      sha256: string;
      sizeBytes: number;
      summary: ChangeSummary;
      warnings: ValidationIssue[];
    }
  | { ok: false; reason: 'invalid'; errors: ValidationIssue[] }
  | { ok: false; reason: 'storage_failed' | 'conflict' | 'locked'; message: string };

export type RollbackResult =
  | { ok: true; version: number }
  | {
      ok: false;
      reason: 'unknown_version' | 'already_live' | 'file_missing' | 'storage_failed';
      message: string;
    };

const encoder = new TextEncoder();
const PUBLISH_LOCK = 724_201; // advisory lock id: one publish or rollback at a time

/** Only publishers and admins may publish or roll back. Checked server-side. */
export async function canPublish(sql: SqlClient, userId: string): Promise<boolean> {
  const { rows } = await sql.query<{ role: string | null }>(
    'select role from public.profiles where user_id = $1',
    [userId],
  );
  return rows[0]?.role === 'publisher' || rows[0]?.role === 'admin';
}

/** Null when this database accepts campus data and publishes, otherwise why not. */
export async function campusWritesBlocked(sql: SqlClient): Promise<string | null> {
  const { rows } = await sql.query<{ reason: string | null }>(
    'select app.campus_writes_blocked() as reason',
  );
  return rows[0]?.reason ?? null;
}

function manifestBytes(manifest: PackManifest): Uint8Array {
  return encoder.encode(`${JSON.stringify(manifest)}\n`);
}

async function uploadManifest(storage: PackStorage, manifest: PackManifest) {
  await storage.upload(MANIFEST_FILE, manifestBytes(manifest), {
    contentType: 'application/json',
    cacheControl: CACHE_CONTROL.manifest,
    upsert: true,
  });
}

async function previousLivePack(deps: PublishDeps): Promise<CampusPack | undefined> {
  if (!deps.gunzip) return undefined;
  const { rows } = await deps.db.query<{ file: string }>(
    `select file from public.pack_versions where status = 'live'`,
  );
  const file = rows[0]?.file;
  const bytes = file ? await deps.storage.download(file) : undefined;
  if (!bytes) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(await deps.gunzip(bytes))) as CampusPack;
  } catch {
    return undefined;
  }
}

export async function publishPack(
  deps: PublishDeps,
  { actor }: { actor: string | null },
): Promise<PublishResult> {
  // Production stays locked until backups work (migration 0900). Checked first, so
  // nothing is uploaded; the database triggers enforce it again inside the transaction.
  const blocked = await campusWritesBlocked(deps.db);
  if (blocked) return { ok: false, reason: 'locked', message: blocked };

  const now = deps.now();
  const { rows } = await deps.db.query<{ next: number }>(
    'select coalesce(max(version), 0) + 1 as next from public.pack_versions',
  );
  const version = Number(rows[0]?.next ?? 1);

  const { pack, report } = await buildPackFromDatabase(deps.db, {
    version,
    generatedAt: now.toISOString(),
    now,
  });
  if (!pack || !report.ok) return { ok: false, reason: 'invalid', errors: report.errors };

  const json = encoder.encode(JSON.stringify(pack));
  const gz = await deps.gzip(json);
  const sized = validatePack(pack, { now, compressedSizeBytes: gz.byteLength });
  if (!sized.ok) return { ok: false, reason: 'invalid', errors: sized.errors };

  const sha256 = await deps.sha256Hex(json);
  const file = campusPackFileName(version);
  if (await deps.storage.exists(file)) {
    return {
      ok: false,
      reason: 'conflict',
      message: `${file} already exists (another publish in progress?)`,
    };
  }
  const summary = summarizeChanges(await previousLivePack(deps), pack);

  try {
    await deps.storage.upload(file, gz, {
      contentType: 'application/gzip',
      cacheControl: CACHE_CONTROL.pack,
      upsert: false,
    });
    await deps.db.transaction(async (tx) => {
      await tx.query('select pg_advisory_xact_lock($1)', [PUBLISH_LOCK]);
      await tx.query(`update public.pack_versions set status = 'previous' where status = 'live'`);
      await tx.query(
        `insert into public.pack_versions (version, schema_version, file, sha256, size_bytes, published_at, published_by, change_summary, status)
         values ($1, $2, $3, $4, $5, $6, $7, $8, 'live')`,
        [
          version,
          pack.schemaVersion,
          file,
          sha256,
          gz.byteLength,
          now.toISOString(),
          actor,
          JSON.stringify(summary),
        ],
      );
      await tx.query(
        `insert into public.audit_log (actor, action, entity, entity_id, diff) values ($1, 'publish', 'pack_versions', $2, $3)`,
        [
          actor,
          String(version),
          JSON.stringify({ version, sha256, sizeBytes: gz.byteLength, summary }),
        ],
      );
      // Last step inside the transaction: if this upload fails, everything above rolls back.
      await uploadManifest(deps.storage, {
        schemaVersion: pack.schemaVersion,
        version,
        file,
        sha256,
        sizeBytes: gz.byteLength,
        publishedAt: now.toISOString(),
      });
    });
  } catch (error) {
    return { ok: false, reason: 'storage_failed', message: (error as Error).message };
  }
  return {
    ok: true,
    version,
    sha256,
    sizeBytes: gz.byteLength,
    summary,
    warnings: report.warnings,
  };
}

export async function rollbackPack(
  deps: PublishDeps,
  { actor, toVersion }: { actor: string | null; toVersion: number },
): Promise<RollbackResult> {
  const { rows } = await deps.db.query<{
    version: number;
    schema_version: number;
    file: string;
    sha256: string;
    size_bytes: number;
    status: string;
  }>(
    'select version, schema_version, file, sha256, size_bytes, status from public.pack_versions where version = $1',
    [toVersion],
  );
  const target = rows[0];
  if (!target)
    return {
      ok: false,
      reason: 'unknown_version',
      message: `Version ${toVersion} was never published.`,
    };
  if (target.status === 'live')
    return { ok: false, reason: 'already_live', message: `Version ${toVersion} is already live.` };
  if (!(await deps.storage.exists(target.file))) {
    return {
      ok: false,
      reason: 'file_missing',
      message: `${target.file} is missing from storage.`,
    };
  }

  try {
    await deps.db.transaction(async (tx) => {
      await tx.query('select pg_advisory_xact_lock($1)', [PUBLISH_LOCK]);
      await tx.query(
        `update public.pack_versions set status = 'rolled_back' where status = 'live'`,
      );
      await tx.query(`update public.pack_versions set status = 'live' where version = $1`, [
        toVersion,
      ]);
      await tx.query(
        `insert into public.audit_log (actor, action, entity, entity_id, diff) values ($1, 'rollback', 'pack_versions', $2, $3)`,
        [actor, String(toVersion), JSON.stringify({ toVersion })],
      );
      await uploadManifest(deps.storage, {
        schemaVersion: target.schema_version,
        version: target.version,
        file: target.file,
        sha256: target.sha256,
        sizeBytes: target.size_bytes,
        publishedAt: deps.now().toISOString(),
      });
    });
  } catch (error) {
    return { ok: false, reason: 'storage_failed', message: (error as Error).message };
  }
  return { ok: true, version: toVersion };
}
