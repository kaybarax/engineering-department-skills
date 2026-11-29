const KEY = 'stale-chunk-reload';

/**
 * After a deploy an open tab asks for a chunk that is gone (404). Reload to get the new version, but not again within
 * 30 seconds, so a chunk that is really missing shows the error page instead of reloading forever.
 */
export function reloadOnStaleChunk(reload = () => window.location.reload(), now = Date.now): () => void {
  const handler = (event: Event) => {
    if (now() - Number(sessionStorage.getItem(KEY) ?? 0) < 30_000) return;
    sessionStorage.setItem(KEY, String(now()));
    event.preventDefault(); // Vite throws otherwise
    reload();
  };
  window.addEventListener('vite:preloadError', handler);
  return () => window.removeEventListener('vite:preloadError', handler);
}
