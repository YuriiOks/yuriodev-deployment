import { useEffect, useState } from 'react';
import { getPhotoDataUrl, persistentPhotoCache } from '../services/dashboards/photoCache';

/** The least a head picture's view has: where it comes from. */
interface HasUrl {
  readonly url: string;
}

/**
 * The head pictures for an `<image>`: the picture's own bytes (a `data:` address, from the shared photo cache) instead of its address, so the
 * 2D figure, the editor and the 3D head share ONE download and a reload asks the network for nothing. The download starts as soon as the
 * placement list is known (here, before the 3D chunk is even asked for). Until a picture is here it is left out (a plain head, no request of
 * the browser's own); when it cannot be read the address is used as it was, so the browser tries by itself. Where the pictures cannot be kept
 * (no Cache Storage: jsdom, an insecure page) the pictures are returned as they came.
 */
export function usePhotoSources<T extends HasUrl, K extends string>(photos: Readonly<Partial<Record<K, T>>> | null): Readonly<Partial<Record<K, T>>> | null {
  const [known, setKnown] = useState<Readonly<Record<string, string | null>>>({});
  const urls = photos ? (Object.values(photos) as (T | undefined)[]).flatMap((photo) => (photo ? [photo.url] : [])) : [];
  const key = urls.join('\n');
  useEffect(() => {
    if (!persistentPhotoCache()) return;
    let current = true;
    for (const url of key === '' ? [] : key.split('\n')) {
      getPhotoDataUrl(url).then(
        (dataUrl) => current && setKnown((before) => (before[url] === dataUrl ? before : { ...before, [url]: dataUrl })),
        () => current && setKnown((before) => (before[url] === null ? before : { ...before, [url]: null })),
      );
    }
    return () => {
      current = false;
    };
  }, [key]);
  if (!photos || !persistentPhotoCache()) return photos;
  const out: Partial<Record<K, T>> = {};
  for (const slot of Object.keys(photos) as K[]) {
    const photo = photos[slot] as T | undefined;
    if (!photo) continue;
    const answer = known[photo.url];
    if (answer === undefined) continue;
    out[slot] = answer === null ? photo : ({ ...photo, url: answer } as T);
  }
  return out;
}
