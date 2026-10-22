/**
 * /api/sb/* on our own domain → the Supabase project of this deployment
 * (Cloudflare Pages Function: functions/api/sb/[[path]].ts). Previews reach
 * staging, the production site reaches production (which refuses campus
 * writes until backups work).
 *
 * Why: the app's pages then only ever talk to their own origin (privacy), and
 * only an explicit allowlist passes: reading labels, signing in, the label
 * tables, and reading your own role. Row-Level Security still decides what a
 * caller may do; the publishable key is public by design.
 */
export interface SupabaseProxyEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
}

const ALLOWED: { methods: string[]; path: RegExp }[] = [
  { methods: ['POST', 'GET'], path: /^rest\/v1\/rpc\/campus_labels$/ },
  { methods: ['POST'], path: /^auth\/v1\/token$/ },
  { methods: ['GET'], path: /^auth\/v1\/user$/ },
  { methods: ['POST'], path: /^auth\/v1\/logout$/ },
  { methods: ['GET'], path: /^rest\/v1\/profiles$/ },
  {
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    path: /^rest\/v1\/(building_labels|entrance_labels)$/,
  },
];
const FORWARD_HEADERS = ['authorization', 'content-type', 'prefer', 'accept', 'content-profile'];

const reply = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });

export async function proxySupabase(
  request: Request,
  env: SupabaseProxyEnv,
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/sb\//, '');
  const method = request.method.toUpperCase();
  const allowed = ALLOWED.some((a) => a.methods.includes(method) && a.path.test(path));
  if (!allowed || path.includes('..')) return reply(404, 'Not found');
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return reply(503, 'Not configured');

  const headers = new Headers({ apikey: env.SUPABASE_PUBLISHABLE_KEY });
  for (const h of FORWARD_HEADERS) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  let upstream: Response;
  try {
    upstream = await fetchImpl(`${env.SUPABASE_URL}/${path}${url.search}`, {
      method,
      headers,
      ...(method !== 'GET' && method !== 'DELETE' && { body: await request.text() }),
    });
  } catch {
    return reply(502, 'Supabase unreachable');
  }
  const out = new Headers({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  const type = upstream.headers.get('content-type');
  if (type) out.set('content-type', type);
  const range = upstream.headers.get('content-range');
  if (range) out.set('content-range', range);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
