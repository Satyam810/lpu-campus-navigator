// Deno adapters shared by our Edge Functions (Supabase runtime).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import postgres from 'npm:postgres@3.4.9';
import type { Database, PackStorage } from './server.bundle.js';

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';

/** The server key, injected by Supabase (new secret keys, or the legacy service_role key). */
function serverKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const first = parsed.default ?? Object.values(parsed)[0];
    if (first) return first;
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

export const admin: SupabaseClient = createClient(SUPABASE_URL, serverKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', {
  max: 1,
  prepare: false,
  onnotice: () => {},
});

type Rows = never[];
export const db: Database = {
  query: async (text, params) => ({
    rows: (await sql.unsafe(text, (params ?? []) as never[])) as Rows,
  }),
  transaction: (fn) =>
    sql.begin((tx) =>
      fn({
        query: async (text, params) => ({
          rows: (await tx.unsafe(text, (params ?? []) as never[])) as Rows,
        }),
      }),
    ) as never,
};

/** Supabase Storage only takes max-age seconds; "no-cache" becomes 0. */
function cacheSeconds(cacheControl: string): string {
  return /max-age=(\d+)/.exec(cacheControl)?.[1] ?? '0';
}

export const packStorage: PackStorage = {
  async exists(path) {
    const { data, error } = await admin.storage
      .from('packs')
      .list('', { search: path, limit: 100 });
    if (error) throw new Error(`storage list failed: ${error.message}`);
    return (data ?? []).some((f) => f.name === path);
  },
  async upload(path, bytes, { contentType, cacheControl, upsert }) {
    const { error } = await admin.storage.from('packs').upload(path, bytes, {
      contentType,
      cacheControl: cacheSeconds(cacheControl),
      upsert,
    });
    if (error) throw new Error(`storage upload of ${path} failed: ${error.message}`);
  },
  async download(path) {
    const { data, error } = await admin.storage.from('packs').download(path);
    if (error || !data) return undefined;
    return new Uint8Array(await data.arrayBuffer());
  },
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const body = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}
export const gzip = (b: Uint8Array) => pipe(b, new CompressionStream('gzip'));
export const gunzip = (b: Uint8Array) => pipe(b, new DecompressionStream('gzip'));
export async function sha256Hex(b: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  return [...digest].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
