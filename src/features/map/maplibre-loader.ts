/**
 * Loads MapLibre from our own origin as its original ES modules (see
 * vite.config.ts: the shared core is then downloaded once, not twice). On map
 * screens, index.html has already started these downloads.
 */
export type MapLibre = typeof import('maplibre-gl');

const MAIN = __MAPLIBRE_URL__;
export const MAPLIBRE_WORKER_URL = MAIN.replace(/maplibre-gl\.mjs$/, 'maplibre-gl-worker.mjs');

let pending: Promise<MapLibre> | undefined;

export function loadMapLibre(): Promise<MapLibre> {
  pending ??= (import(/* @vite-ignore */ MAIN) as Promise<MapLibre>).then((ml) => {
    ml.setWorkerUrl(MAPLIBRE_WORKER_URL);
    return ml;
  });
  return pending;
}
