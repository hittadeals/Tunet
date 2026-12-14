/**
 * Fingerprint of the JavaScript bundle that is running in this tab. The server
 * reports the bundle it serves, so comparing the two tells a cached PWA apart
 * from an up-to-date one: a stale client keeps rendering the old build while
 * `/api/health` already reports the new one.
 */
export const getLoadedBundleHash = (doc = globalThis.document) => {
  if (!doc?.querySelectorAll) return '';

  const scripts = [...doc.querySelectorAll('script[src]')];
  for (const script of scripts) {
    const src = String(script.getAttribute('src') || '');
    const match = src.match(/assets\/index-([A-Za-z0-9_-]+)\.js/);
    if (match) return match[1];
  }

  return '';
};
