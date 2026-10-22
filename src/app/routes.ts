/**
 * Every client-side route the app serves, as Cloudflare path patterns.
 * public/_redirects must rewrite each of these to /index.html (checked by
 * tests/unit/redirects.test.ts). Anything else, including missing files under
 * /packs, /tiles and /assets, gets a real 404 from public/404.html.
 * Add new routes here when the router is built (M5).
 */
export const APP_ROUTE_PATTERNS = [
  '/q/*',
  '/prototype',
  '/kit',
  '/kit/specs',
  '/admin/label',
] as const;
