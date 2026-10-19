/**
 * Serves /packs/* on our own domain from the public Supabase Storage bucket
 * (runs as a Cloudflare Pages Function: functions/packs/[[path]].ts).
 *
 * Why a proxy: the app then only talks to its own origin (privacy test), and
 * the cache headers are exactly our policy (Supabase Storage can only set
 * max-age). Only the manifest and versioned pack files are passed through;
 * everything else is a real 404 without contacting Supabase.
 */
import { CACHE_CONTROL } from '../core/pack/cache-policy';

export interface ProxyEnv {
  /** e.g. https://<ref>.supabase.co (public). Production -> production project, previews -> staging. */
  SUPABASE_URL?: string;
}

const MANIFEST = 'pack-manifest.json';
const PACK_FILE = /^campus-pack-v\d{1,9}\.json\.gz$/;

function respond(
  status: number,
  body: BodyInit | null,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: { 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', ...headers },
  });
}
const notFound = () =>
  respond(404, 'Not found', {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-cache',
  });

export async function proxyPack(
  request: Request,
  env: ProxyEnv,
  fetchImpl: (url: string) => Promise<Response>,
): Promise<Response> {
  const response = await serve(request, env, fetchImpl);
  // Not secret: lets setup be checked from outside (is SUPABASE_URL set for this deployment?).
  response.headers.set('x-pack-proxy', env.SUPABASE_URL ? 'configured' : 'not-configured');
  return response;
}

async function serve(
  request: Request,
  env: ProxyEnv,
  fetchImpl: (url: string) => Promise<Response>,
): Promise<Response> {
  const file = new URL(request.url).pathname.replace(/^\/packs\//, '');
  const isManifest = file === MANIFEST;
  if (!isManifest && !PACK_FILE.test(file)) return notFound();
  if (!env.SUPABASE_URL) return notFound();

  let upstream: Response;
  try {
    upstream = await fetchImpl(`${env.SUPABASE_URL}/storage/v1/object/public/packs/${file}`);
  } catch {
    return respond(502, 'Storage unreachable', { 'cache-control': 'no-cache' });
  }
  if (upstream.status === 400 || upstream.status === 404) return notFound();
  if (!upstream.ok) return respond(502, 'Storage error', { 'cache-control': 'no-cache' });

  return respond(200, upstream.body, {
    'content-type': isManifest ? 'application/json' : 'application/gzip',
    'cache-control': isManifest ? CACHE_CONTROL.manifest : CACHE_CONTROL.pack,
  });
}
