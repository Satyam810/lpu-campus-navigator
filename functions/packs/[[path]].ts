/**
 * Cloudflare Pages Function for /packs/*: serves the campus pack and manifest
 * from Supabase Storage on our own domain. Logic and tests: src/server/pack-proxy.ts.
 * Set SUPABASE_URL in Cloudflare Pages -> Settings -> Variables (production:
 * production project URL; preview: staging project URL). It is public, not a secret.
 */
import { proxyPack, type ProxyEnv } from '../../src/server/pack-proxy';

interface Context {
  request: Request;
  env: ProxyEnv;
}

export const onRequestGet = ({ request, env }: Context) =>
  proxyPack(request, env, (url) => fetch(url));
export const onRequestHead = onRequestGet;
