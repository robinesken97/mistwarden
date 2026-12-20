// Added for Mistwarden on 2026-12-18.
// ============================================
// Reloading once after a deploy replaced the app's files
//
// Every page is its own chunk with a hashed name (App.tsx, lazy). A tab open
// across a deploy still asks for the old names, which the new image no
// longer has, and the import fails ("Failed to fetch dynamically imported
// module"). The only cure is the new index.html, so the page reloads itself
// once. Two ways in, one guard:
// - Vite's `vite:preloadError`, fired on window by every failed dynamic
//   import of the build (installStaleChunkReload, from main.tsx);
// - the app's ErrorBoundary, for an import error that reaches React.
//
// The guard: the time of the reload is kept in sessionStorage, so a page
// that fails again within RELOAD_WINDOW_MS of its own reload (a broken
// deploy, a proxy serving old files) shows the error instead of reloading
// for ever. Without sessionStorage there is no guard, so no reload.
//
// Offline (navigator.onLine false), a reload would only trade the page for
// the browser's offline page, so none is made: the ErrorBoundary shows its
// Reload Page button, to press once the connection is back. Nothing is
// recorded, so the next failure online still reloads.
//
// Unsaved work: the reload goes through leavePageWith (services/pageLeave.ts),
// so whatever registered work that leaving would lose asks first, and the
// browser asks too where a page listens for beforeunload (hooks/useLeaveGuard.ts).
// ============================================

import { leavePageWith } from '@/services/pageLeave';

/** The sessionStorage key holding when the page last reloaded for a stale chunk (ms since the epoch). */
export const STALE_CHUNK_RELOAD_KEY = 'mistwarden.staleChunkReloadAt';
/** A failure this soon after the page's own reload is a loop, not a deploy. */
export const RELOAD_WINDOW_MS = 30_000;

/** Whether `error` is a dynamic import that failed to load: the wording of Chromium, Firefox, Safari and Vite. */
export function isStaleChunkError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : typeof error === 'string' ? error : '';
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i.test(text);
}

export interface StaleChunkDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** False when the browser knows it is offline (navigator.onLine). */
  online: () => boolean;
  now: () => number;
  /** Leaves the page with `go` once unsaved work lets it. */
  leave: (go: () => void) => void;
  reload: () => void;
}

/**
 * - `reloading`: the reload was asked for.
 * - `pending`: one was already asked for on this page.
 * - `loop`: the page reloaded for this within RELOAD_WINDOW_MS, or there is
 *   no sessionStorage to guard with: the error is shown instead.
 * - `offline`: the browser is offline: the error is shown, with its manual
 *   Reload Page button.
 */
export type StaleChunkOutcome = 'reloading' | 'pending' | 'loop' | 'offline';

/** Whether the browser says it is online; true where it cannot tell. */
export function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function sessionStorageOrNull(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const browserDeps = (): StaleChunkDeps => ({
  storage: sessionStorageOrNull(),
  online: browserOnline,
  now: () => Date.now(),
  leave: leavePageWith,
  reload: () => window.location.reload(),
});

let asked = false;

/** Reload the page once for a stale chunk, unless it already did so moments ago (see the header). */
export function reloadForStaleChunk(deps: StaleChunkDeps = browserDeps()): StaleChunkOutcome {
  if (asked) return 'pending';
  if (!deps.online()) return 'offline';
  const { storage } = deps;
  if (!storage) return 'loop';
  const now = deps.now();
  try {
    const last = Number(storage.getItem(STALE_CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && now - last >= 0 && now - last < RELOAD_WINDOW_MS) return 'loop';
    storage.setItem(STALE_CHUNK_RELOAD_KEY, String(now));
  } catch {
    // Storage refused (full, or blocked): no guard, so no reload.
    return 'loop';
  }
  asked = true;
  deps.leave(() => deps.reload());
  return 'reloading';
}

/** For tests: forget that a reload was asked for on this page. */
export function resetStaleChunkReloadForTests(): void {
  asked = false;
}

/**
 * Listen for Vite's `vite:preloadError`. The event is not prevented, so the
 * import still fails as it would and the ErrorBoundary shows its page while
 * the reload is under way, or for good when it is held back.
 */
export function installStaleChunkReload(target: Window = window): () => void {
  const onPreloadError = () => {
    reloadForStaleChunk();
  };
  target.addEventListener('vite:preloadError', onPreloadError);
  return () => target.removeEventListener('vite:preloadError', onPreloadError);
}
