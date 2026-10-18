// POST /functions/v1/record-stats  {"metric":"search"}: anonymous daily counters (spec §14).
// No user ids, no IP addresses, no locations are stored. The rate limit lives in memory only.
import { sanitizeStat } from '../_shared/server.bundle.js';
import { db, json } from '../_shared/platform.ts';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const MAX_BODY_BYTES = 1024;
const recent = new Map<string, { count: number; since: number }>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const entry = recent.get(key);
  if (!entry || now - entry.since > WINDOW_MS) {
    if (recent.size > 10_000) recent.clear();
    recent.set(key, { count: 1, since: now });
    return false;
  }
  entry.count++;
  return entry.count > MAX_PER_WINDOW;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const caller = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (rateLimited(caller)) return json(429, { error: 'Too many requests.' });
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json(413, { error: 'Too large.' });
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return json(400, { error: 'Send JSON.' });
  }
  const stat = sanitizeStat(input);
  if (!stat) return json(400, { error: 'Unknown metric.' });
  await db.query('select app.record_metric($1, $2)', [stat.metric, stat.dimension]);
  return new Response(null, { status: 204 });
});
