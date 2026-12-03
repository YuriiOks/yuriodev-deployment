import { requestBlob } from './liveApi';

// The owner's head pictures, fetched at most once per address and kept. The address carries the version (`?v=<updated_at>`), so a replaced
// picture is a new address. The dev and stage proxies force `Cache-Control: no-store` on everything (nginx-proxy/dev.conf drops the app's own
// header), so the browser's HTTP cache never keeps a picture there; this keeps them itself:
//   1. in memory for the session (a request still in flight is shared, not repeated),
//   2. in the browser's Cache Storage across reloads (when it exists: not in jsdom or an insecure page), where only the newest version of a
//      slot is kept,
//   3. otherwise one request through the picture gate (`requestBlob`: a gate of its own, a 429 waited out).
// So the 2D figure, the 3D head and the editor share one download, and a reload asks the network for nothing. A failed fetch is not
// remembered, so the next ask tries again.

const CACHE_NAME = 'gym-head-pictures-v1';

const blobs = new Map<string, Promise<Blob>>();
const dataUrls = new Map<string, Promise<string>>();

/** True when pictures can be kept across reloads here (the Cache Storage API exists). */
export function persistentPhotoCache(): boolean {
  return typeof caches !== 'undefined';
}

const slotOf = (url: string): string => url.split('?')[0];

async function readStored(url: string): Promise<Blob | null> {
  if (!persistentPhotoCache()) return null;
  try {
    const hit = await (await caches.open(CACHE_NAME)).match(url);
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

async function store(url: string, blob: Blob): Promise<void> {
  if (!persistentPhotoCache()) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    // An older version of the same slot is of no use any more.
    const href = new URL(url, location.href).href;
    for (const key of await cache.keys()) if (key.url !== href && slotOf(key.url) === slotOf(href)) await cache.delete(key);
    await cache.put(url, new Response(blob));
  } catch {
    // Storage full or refused: the picture still works for this session.
  }
}

async function load(url: string): Promise<Blob> {
  const stored = await readStored(url);
  if (stored) return stored;
  const blob = await requestBlob(url);
  void store(url, blob);
  return blob;
}

/** The picture's bytes: from memory, else from the Cache Storage, else one request. Never cancelled by a caller leaving. */
export function getPhotoBlob(url: string): Promise<Blob> {
  const known = blobs.get(url);
  if (known) return known;
  const fresh = load(url);
  blobs.set(url, fresh);
  fresh.catch(() => {
    if (blobs.get(url) === fresh) blobs.delete(url);
  });
  return fresh;
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('not a data address')));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(blob);
  });
}

/** The picture as a `data:` address (the CSP allows `img-src data:`, not `blob:`), for an `<image>` that would otherwise download it again. */
export function getPhotoDataUrl(url: string): Promise<string> {
  const known = dataUrls.get(url);
  if (known) return known;
  const fresh = getPhotoBlob(url).then(toDataUrl);
  dataUrls.set(url, fresh);
  fresh.catch(() => {
    if (dataUrls.get(url) === fresh) dataUrls.delete(url);
  });
  return fresh;
}

/** Forgets every picture held in memory (a test's clean start; the Cache Storage is left alone). */
export function resetPhotoCache(): void {
  blobs.clear();
  dataUrls.clear();
}
