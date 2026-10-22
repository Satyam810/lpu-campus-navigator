/**
 * Cloudflare Pages Function for /api/sb/*: an allowlisted pass-through to this
 * deployment's Supabase project (labels, admin sign-in). Logic and tests:
 * src/server/sb-proxy.ts. Needs SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in
 * Cloudflare Pages -> Settings -> Variables (both public, not secrets):
 * Preview = staging project, Production = production project.
 */
import { proxySupabase, type SupabaseProxyEnv } from '../../../src/server/sb-proxy';

interface Context {
  request: Request;
  env: SupabaseProxyEnv;
}

export const onRequest = ({ request, env }: Context) =>
  proxySupabase(request, env, (url, init) => fetch(url, init));
