import { requestBlob } from './liveApi';

// The owner's head pictures, fetched once per address. The address carries the version (`?v=<updated_at>`), so a replaced picture is a new
// address; the browser keeps one for good (the server says `private, immutable` for an address with a version) and this keeps the same
// promise in memory for the session, so the 3D head, a second view of it and anything else that wants the bytes share ONE request. The
// request goes through the API's own gate (`requestBlob`: bounded in flight, a 429 waited out), never around it. A failed fetch is not
// remembered, so the next ask tries again.

const blobs = new Map<string, Promise<Blob>>();

/** The picture's bytes, from memory when this address was asked for before (a request still in flight is shared, not repeated). */
export function getPhotoBlob(url: string): Promise<Blob> {
  const known = blobs.get(url);
  if (known) return known;
  const fresh = requestBlob(url);
  blobs.set(url, fresh);
  fresh.catch(() => {
    if (blobs.get(url) === fresh) blobs.delete(url);
  });
  return fresh;
}

/** Forgets every picture (a test's clean start). */
export function resetPhotoCache(): void {
  blobs.clear();
}
