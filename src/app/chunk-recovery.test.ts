import { describe, expect, it, vi } from 'vitest';
import {
  RELOAD_GUARD_MS,
  RELOAD_KEY,
  handleChunkLoadFailure,
  importWithRecovery,
  installChunkRecovery,
  isChunkLoadError,
  type ChunkRecoveryDeps,
} from './chunk-recovery';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

function deps(overrides: Partial<ChunkRecoveryDeps> = {}) {
  const storage = memoryStorage();
  const reload = vi.fn();
  let now = 1_000_000;
  const d: ChunkRecoveryDeps = { storage: () => storage, reload, now: () => now, ...overrides };
  return { d, storage, reload, advance: (ms: number) => (now += ms) };
}

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/map-abc.js', // Chrome
    'Importing a module script failed.', // Safari
    'error loading dynamically imported module: https://x/assets/map-abc.js', // Firefox
    "'text/html' is not a valid JavaScript MIME type.", // HTML served for a JS chunk
    'Unable to preload CSS for /assets/map-abc.css', // Vite CSS preload
  ])('recognises: %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
  });

  it('ignores ordinary errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('handleChunkLoadFailure', () => {
  it('first failure: remembers the time and reloads once', () => {
    const { d, storage, reload } = deps();
    expect(handleChunkLoadFailure(d)).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.data.get(RELOAD_KEY)).toBe('1000000');
  });

  it('fails again right after that reload: gives up (no reload loop)', () => {
    const { d, reload, advance } = deps();
    handleChunkLoadFailure(d);
    advance(5_000);
    expect(handleChunkLoadFailure(d)).toBe('gave_up');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps giving up for repeated failures inside the guard window', () => {
    const { d, reload, advance } = deps();
    handleChunkLoadFailure(d);
    for (let i = 0; i < 10; i++) {
      advance(1_000);
      handleChunkLoadFailure(d);
    }
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a new deploy much later may reload once again', () => {
    const { d, reload, advance } = deps();
    handleChunkLoadFailure(d);
    advance(RELOAD_GUARD_MS + 1);
    expect(handleChunkLoadFailure(d)).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('storage unavailable (private mode): never reloads, because a loop could not be prevented', () => {
    const { d, reload } = deps({
      storage: () => {
        throw new Error('SecurityError');
      },
    });
    expect(handleChunkLoadFailure(d)).toBe('gave_up');
    expect(reload).not.toHaveBeenCalled();
  });

  it('storage that refuses writes: never reloads', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const { d, reload } = deps({ storage: () => storage });
    expect(handleChunkLoadFailure(d)).toBe('gave_up');
    expect(reload).not.toHaveBeenCalled();
  });

  it('garbage in storage is treated as "never reloaded"', () => {
    const storage = memoryStorage({ [RELOAD_KEY]: 'not-a-number' });
    const { d, reload } = deps({ storage: () => storage });
    expect(handleChunkLoadFailure(d)).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('installChunkRecovery (Vite preload errors)', () => {
  it('reloads on the first vite:preloadError and stops the error from surfacing', () => {
    const { d, reload } = deps();
    const target = new EventTarget();
    installChunkRecovery(target, d);
    const event = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('lets the second error surface, so the error screen can offer a Reload button', () => {
    const { d, reload } = deps();
    const target = new EventTarget();
    installChunkRecovery(target, d);
    target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    const second = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false);
  });
});

describe('importWithRecovery (lazy-loaded code)', () => {
  it('passes the module through when it loads', async () => {
    const { d } = deps();
    await expect(importWithRecovery(async () => ({ ok: 1 }), d)).resolves.toEqual({ ok: 1 });
  });

  it('reloads on a stale-chunk failure and never resolves (the page is going away)', async () => {
    const { d, reload } = deps();
    const pending = importWithRecovery(async () => {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/map-old.js');
    }, d);
    const settled = await Promise.race([
      pending.then(
        () => 'settled',
        () => 'settled',
      ),
      new Promise((r) => setTimeout(() => r('pending'), 20)),
    ]);
    expect(settled).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('rethrows when it already reloaded, so the error screen can show', async () => {
    const { d } = deps();
    handleChunkLoadFailure(d);
    const error = new TypeError('Importing a module script failed.');
    await expect(importWithRecovery(async () => Promise.reject(error), d)).rejects.toBe(error);
  });

  it('rethrows ordinary errors untouched, without reloading', async () => {
    const { d, reload } = deps();
    const error = new Error('bug in module');
    await expect(importWithRecovery(async () => Promise.reject(error), d)).rejects.toBe(error);
    expect(reload).not.toHaveBeenCalled();
  });
});
