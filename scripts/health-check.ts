/**
 * Health check for each configured Supabase project (spec §13).
 * Run by .github/workflows/health-check.yml; locally: npm run health.
 * Reads only PUBLIC values (project URL, publishable key, site URL) from the environment:
 *   STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY, STAGING_SITE_URL (optional)
 *   PRODUCTION_SUPABASE_URL, PRODUCTION_SUPABASE_PUBLISHABLE_KEY, PRODUCTION_SITE_URL (optional)
 * Exit code 1 when any configured project fails (GitHub then emails the repo owner).
 */
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { checkHealth, type HealthTarget } from '../src/server/health';

const targets: HealthTarget[] = [];
for (const name of ['staging', 'production']) {
  const prefix = name.toUpperCase();
  const supabaseUrl = process.env[`${prefix}_SUPABASE_URL`];
  const publishableKey = process.env[`${prefix}_SUPABASE_PUBLISHABLE_KEY`];
  if (!supabaseUrl || !publishableKey) {
    console.log(
      `${name}: not configured yet (set ${prefix}_SUPABASE_URL and ${prefix}_SUPABASE_PUBLISHABLE_KEY), skipped.`,
    );
    continue;
  }
  targets.push({
    name,
    supabaseUrl,
    publishableKey,
    siteUrl: process.env[`${prefix}_SITE_URL`] || undefined,
  });
}

let failed = false;
for (const target of targets) {
  const result = await checkHealth(target, {
    fetch: (url, init) => fetch(url, init),
    sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
    gunzip: async (b) => new Uint8Array(gunzipSync(b)),
  });
  console.log(`${result.ok ? 'OK  ' : 'FAIL'} ${result.target}`);
  for (const c of result.checks) console.log(`     ${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`);
  failed ||= !result.ok;
}
if (failed) process.exit(1);
