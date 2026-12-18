// Added for Mistwarden on 2026-12-18: the reload after a deploy replaced the app's chunks, and its loop guard.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  RELOAD_WINDOW_MS, STALE_CHUNK_RELOAD_KEY, installStaleChunkReload, isStaleChunkError,
  reloadForStaleChunk, resetStaleChunkReloadForTests, type StaleChunkDeps,
} from '../staleChunkReload';
import { registerLeaveGuard } from '../pageLeave';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => { items.set(k, v); },
    items,
  };
}

function deps(over: Partial<StaleChunkDeps> = {}): StaleChunkDeps & { reload: ReturnType<typeof vi.fn> } {
  const reload = vi.fn();
  return { storage: memoryStorage(), online: () => true, now: () => 1_000_000, leave: (go) => go(), reload, ...over } as StaleChunkDeps & { reload: ReturnType<typeof vi.fn> };
}

beforeEach(() => resetStaleChunkReloadForTests());

describe('isStaleChunkError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/CampaignPage-abc.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/index-abc.css',
  ])('knows %s', (message) => {
    expect(isStaleChunkError(new TypeError(message))).toBe(true);
  });

  it('knows a ChunkLoadError by name', () => {
    const error = new Error('Loading chunk 7 failed');
    error.name = 'ChunkLoadError';
    expect(isStaleChunkError(error)).toBe(true);
  });

  it('leaves any other error alone', () => {
    expect(isStaleChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
  });
});

describe('reloadForStaleChunk', () => {
  it('reloads once and records when', () => {
    const d = deps();
    expect(reloadForStaleChunk(d)).toBe('reloading');
    expect(d.reload).toHaveBeenCalledTimes(1);
    expect((d.storage as ReturnType<typeof memoryStorage>).items.get(STALE_CHUNK_RELOAD_KEY)).toBe('1000000');
  });

  it('asks only once on the same page, however many imports fail', () => {
    const d = deps();
    reloadForStaleChunk(d);
    expect(reloadForStaleChunk(d)).toBe('pending');
    expect(d.reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload again within the window after its own reload: no loop', () => {
    const storage = memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: String(1_000_000 - RELOAD_WINDOW_MS + 1) });
    const d = deps({ storage });
    expect(reloadForStaleChunk(d)).toBe('loop');
    expect(d.reload).not.toHaveBeenCalled();
  });

  it('reloads again once the window has passed (the next deploy)', () => {
    const storage = memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: String(1_000_000 - RELOAD_WINDOW_MS) });
    const d = deps({ storage });
    expect(reloadForStaleChunk(d)).toBe('reloading');
    expect(d.reload).toHaveBeenCalledTimes(1);
  });

  it('ignores a stored time that is garbage or in the future', () => {
    expect(reloadForStaleChunk(deps({ storage: memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: 'x' }) }))).toBe('reloading');
    resetStaleChunkReloadForTests();
    expect(reloadForStaleChunk(deps({ storage: memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: '9999999999999' }) }))).toBe('reloading');
  });

  it('does not reload without sessionStorage, as nothing would stop a loop', () => {
    const d = deps({ storage: null });
    expect(reloadForStaleChunk(d)).toBe('loop');
    const refusing = deps({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
    expect(reloadForStaleChunk(refusing)).toBe('loop');
    expect(d.reload).not.toHaveBeenCalled();
    expect(refusing.reload).not.toHaveBeenCalled();
  });

  it('does not reload while offline, and records nothing, so the next failure online still reloads', () => {
    const storage = memoryStorage();
    const offline = deps({ storage, online: () => false });
    expect(reloadForStaleChunk(offline)).toBe('offline');
    expect(offline.reload).not.toHaveBeenCalled();
    expect(storage.items.has(STALE_CHUNK_RELOAD_KEY)).toBe(false);

    const online = deps({ storage });
    expect(reloadForStaleChunk(online)).toBe('reloading');
    expect(online.reload).toHaveBeenCalledTimes(1);
  });

  it('lets unsaved work ask first: no reload while a leave guard says no', async () => {
    const unregister = registerLeaveGuard(async () => false);
    try {
      const { leavePageWith } = await import('../pageLeave');
      const d = deps({ leave: leavePageWith });
      expect(reloadForStaleChunk(d)).toBe('reloading');
      await new Promise((r) => setTimeout(r, 0));
      expect(d.reload).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('reloads once the leave guard lets the page go', async () => {
    const unregister = registerLeaveGuard(async () => true);
    try {
      const { leavePageWith } = await import('../pageLeave');
      const d = deps({ leave: leavePageWith });
      reloadForStaleChunk(d);
      await new Promise((r) => setTimeout(r, 0));
      expect(d.reload).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });
});

describe('installStaleChunkReload', () => {
  it('reloads on vite:preloadError, guarded by sessionStorage', () => {
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } });
    window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    const uninstall = installStaleChunkReload();
    try {
      window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).not.toBeNull();
    } finally {
      uninstall();
      Object.defineProperty(window, 'location', { configurable: true, value: location });
      window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    }
  });
});

describe('ErrorBoundary', () => {
  it('reloads once for a stale chunk and says the app was updated', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { default: ErrorBoundary } = await import('@/components/common/ErrorBoundary');
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } });
    window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Gone = () => { throw new TypeError('Failed to fetch dynamically imported module: /assets/CampaignPage-old.js'); };
    try {
      render(<ErrorBoundary><Gone /></ErrorBoundary>);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/was updated while this page was open/)).toBeTruthy();
    } finally {
      quiet.mockRestore();
      Object.defineProperty(window, 'location', { configurable: true, value: location });
      window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    }
  });
});

describe('ErrorBoundary offline', () => {
  it('does not reload while offline and offers the manual Reload Page button', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { default: ErrorBoundary } = await import('@/components/common/ErrorBoundary');
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } });
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Gone = () => { throw new TypeError('Failed to fetch dynamically imported module: /assets/CampaignPage-old.js'); };
    try {
      render(<ErrorBoundary><Gone /></ErrorBoundary>);
      expect(reload).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBeNull();
      expect(screen.getByText(/you are offline/)).toBeTruthy();
      screen.getByRole('button', { name: /Reload Page/ }).click();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      quiet.mockRestore();
      onLine.mockRestore();
      Object.defineProperty(window, 'location', { configurable: true, value: location });
      window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    }
  });
});
