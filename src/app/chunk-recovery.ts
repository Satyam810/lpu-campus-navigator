/**
 * Recovery from stale code chunks after a new deploy.
 *
 * A phone may still run the previous app version. When it lazy-loads a code
 * file that the new deploy removed, the request fails (real 404 for /assets/*)
 * or returns HTML. We reload the page once to pick up the new version.
 *
 * Loop guard: the time of the reload is kept in sessionStorage and is never
 * cleared on startup. A second failure within RELOAD_GUARD_MS means the
 * problem is not a stale tab, so we give up and let the error screen show
 * (with its own Reload button). If storage is unavailable we never reload,
 * because a loop could not be ruled out.
 */
export const RELOAD_KEY = 'lpu-nav:chunk-reload-at';
export const RELOAD_GUARD_MS = 60_000;

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ChunkRecoveryDeps {
  /** May throw (e.g. storage blocked in private mode). */
  storage: () => MinimalStorage;
  reload: () => void;
  now: () => number;
}

const browserDeps: ChunkRecoveryDeps = {
  storage: () => window.sessionStorage,
  reload: () => window.location.reload(),
  now: () => Date.now(),
};

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i, // Chrome, Edge
  /importing a module script failed/i, // Safari
  /error loading dynamically imported module/i, // Firefox
  /is not a valid javascript mime type/i, // HTML returned for a JS file
  /unable to preload css/i, // Vite CSS preload
];

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR_PATTERNS.some((p) => p.test(error.message));
}

export function handleChunkLoadFailure(
  deps: ChunkRecoveryDeps = browserDeps,
): 'reloading' | 'gave_up' {
  try {
    const storage = deps.storage();
    const last = Number(storage.getItem(RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && deps.now() - last < RELOAD_GUARD_MS) return 'gave_up';
    storage.setItem(RELOAD_KEY, String(deps.now()));
  } catch {
    return 'gave_up';
  }
  deps.reload();
  return 'reloading';
}

/** Handles Vite's `vite:preloadError` (fired when a lazy chunk or its CSS fails to load). */
export function installChunkRecovery(
  target: EventTarget = window,
  deps: ChunkRecoveryDeps = browserDeps,
) {
  target.addEventListener('vite:preloadError', (event) => {
    if (handleChunkLoadFailure(deps) === 'reloading') event.preventDefault();
  });
}

/**
 * Wrap lazy imports with this, e.g. `lazy(() => importWithRecovery(() => import('./Map')))`.
 * On a stale chunk it reloads and never settles (the page is going away);
 * otherwise errors pass through to the error boundary.
 */
export async function importWithRecovery<T>(
  load: () => Promise<T>,
  deps: ChunkRecoveryDeps = browserDeps,
): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (isChunkLoadError(error) && handleChunkLoadFailure(deps) === 'reloading') {
      return new Promise<T>(() => {});
    }
    throw error;
  }
}
