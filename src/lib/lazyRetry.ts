import { ComponentType, lazy } from 'react';

// Each new version of the app replaces its files: a copy opened before it (phones keep the app
// open for days) asks for files that are gone. Then the page is reloaded once, which brings the
// new version, instead of failing (a blank screen).
const KEY = 'cronulla_chunk_reload';

export const isChunkError = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|ChunkLoadError|Unable to preload CSS|MIME type/i.test(
    String((e as Error)?.message || e)
  );

// Reloads unless it already did in the last minute (no loops when offline).
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 60000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {}
  window.location.reload();
  return true;
}

export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch(e => {
      if (isChunkError(e) && reloadForNewVersion()) return new Promise<{ default: T }>(() => {});
      throw e;
    })
  );
}

// Vite tells when a file it preloads is missing: same remedy.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', event => {
    if (reloadForNewVersion()) event.preventDefault();
  });
}
