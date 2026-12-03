import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from './liveApi';
import { getPhotoBlob, getPhotoDataUrl, persistentPhotoCache, resetPhotoCache } from './photoCache';

// Invented: a fake fetch answers with made-up statuses; no picture is involved.

const answer = (status: number, headers: Record<string, string> = {}, bytes = 'x') => ({ ok: status >= 200 && status < 300, status, headers: { get: (name: string) => headers[name] ?? null }, blob: async () => new Blob([bytes]) });
/** Lets the promise chains of the storage calls run to the end. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const URL_A = '/api/dashboards/v1/gym/profile/photo/front?v=1';

beforeEach(() => {
  resetPhotoCache();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('getPhotoBlob', () => {
  it('asks once per address, however many ask and whenever, with the page\'s credentials', async () => {
    const fetchFake = vi.fn(async () => answer(200));
    vi.stubGlobal('fetch', fetchFake);
    const [a, b] = await Promise.all([getPhotoBlob(URL_A), getPhotoBlob(URL_A)]);
    const later = await getPhotoBlob(URL_A);
    expect(a).toBe(b);
    expect(later).toBe(a);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    expect(fetchFake).toHaveBeenCalledWith(URL_A, expect.objectContaining({ credentials: 'same-origin' }));
    await getPhotoBlob('/api/dashboards/v1/gym/profile/photo/front?v=2');
    expect(fetchFake).toHaveBeenCalledTimes(2);
  });

  it('does not remember a failure: the next ask tries again', async () => {
    const fetchFake = vi.fn().mockResolvedValueOnce(answer(404)).mockResolvedValueOnce(answer(200));
    vi.stubGlobal('fetch', fetchFake);
    await expect(getPhotoBlob(URL_A)).rejects.toMatchObject({ status: 404 });
    await expect(getPhotoBlob(URL_A)).resolves.toBeInstanceOf(Blob);
    expect(fetchFake).toHaveBeenCalledTimes(2);
  });

  it('waits out a 429 for the time Retry-After names, then gets the picture', async () => {
    const fetchFake = vi.fn().mockResolvedValueOnce(answer(429, { 'Retry-After': '3' })).mockResolvedValueOnce(answer(200));
    vi.stubGlobal('fetch', fetchFake);
    const pending = getPhotoBlob(URL_A);
    await vi.advanceTimersByTimeAsync(2900);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    await expect(pending).resolves.toBeInstanceOf(Blob);
    expect(fetchFake).toHaveBeenCalledTimes(2);
  });

  it('waits 1.5 s then 4 s when the 429 names no time, and gives up after that with the 429', async () => {
    const fetchFake = vi.fn(async () => answer(429));
    vi.stubGlobal('fetch', fetchFake);
    const pending = getPhotoBlob(URL_A);
    const outcome = pending.then(
      () => 'ok',
      (error: { status?: number }) => error.status,
    );
    await vi.advanceTimersByTimeAsync(1499);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(fetchFake).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchFake).toHaveBeenCalledTimes(3);
    expect(await outcome).toBe(429);
  });

  it('tries a dropped connection once more after a pause, and no more than once', async () => {
    const down = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(answer(200));
    vi.stubGlobal('fetch', down);
    const pending = getPhotoBlob(URL_A);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toBeInstanceOf(Blob);
    expect(down).toHaveBeenCalledTimes(2);

    resetPhotoCache();
    const dead = vi.fn(async () => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', dead);
    const failing = getPhotoBlob(URL_A).then(
      () => 'ok',
      (error: { code?: string }) => error.code,
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(await failing).toBe('network');
    expect(dead).toHaveBeenCalledTimes(2);
  });

  it('is not held up by the page\'s own requests: with the API gate full of hanging calls the picture is asked for at once, no timer needed', async () => {
    const hanging = new AbortController();
    const fetchFake = vi.fn((url: string) => (url.includes('/photo/') ? Promise.resolve(answer(200)) : new Promise<never>(() => {})));
    vi.stubGlobal('fetch', fetchFake);
    // Six calls to the API: four hold its gate, two queue behind them, none ever answers.
    for (let i = 0; i < 6; i += 1) void request(`/slow/${i}`, { signal: hanging.signal }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const apiCalls = fetchFake.mock.calls.length;
    expect(apiCalls).toBe(4);
    const pending = getPhotoBlob(URL_A);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFake).toHaveBeenCalledTimes(apiCalls + 1);
    expect(fetchFake.mock.calls[apiCalls][0]).toBe(URL_A);
    await expect(pending).resolves.toBeInstanceOf(Blob);
    hanging.abort();
    await vi.advanceTimersByTimeAsync(0);
  });

  it('asks for at most three pictures at once and the rest in turn, none of them waiting on a timer', async () => {
    const release: (() => void)[] = [];
    const fetchFake = vi.fn(() => new Promise((resolve) => release.push(() => resolve(answer(200)))));
    vi.stubGlobal('fetch', fetchFake);
    const all = [1, 2, 3, 4, 5].map((v) => getPhotoBlob(`/api/dashboards/v1/gym/profile/photo/front?v=${v}`));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFake).toHaveBeenCalledTimes(3);
    release.splice(0).forEach((done) => done());
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFake).toHaveBeenCalledTimes(5);
    release.splice(0).forEach((done) => done());
    await Promise.all(all);
  });
});

describe('the persistent cache (the Cache Storage, when the page has one)', () => {
  /** A Cache Storage that keeps what it is given, in memory. */
  function fakeStorage() {
    const entries = new Map<string, Response>();
    const cache = {
      match: vi.fn(async (url: string) => entries.get(new URL(url, location.href).href)),
      put: vi.fn(async (url: string, response: Response) => void entries.set(new URL(url, location.href).href, response)),
      keys: vi.fn(async () => [...entries.keys()].map((url) => ({ url }))),
      delete: vi.fn(async (key: { url: string }) => entries.delete(key.url)),
    };
    vi.stubGlobal('caches', { open: vi.fn(async () => cache) });
    return { entries, cache };
  }

  it('says whether the page can keep pictures', () => {
    expect(persistentPhotoCache()).toBe(false);
    fakeStorage();
    expect(persistentPhotoCache()).toBe(true);
  });

  it('keeps a downloaded picture, so a reload (a fresh memory) asks the network for nothing', async () => {
    const { entries } = fakeStorage();
    const fetchFake = vi.fn(async () => answer(200));
    vi.stubGlobal('fetch', fetchFake);
    await getPhotoBlob(URL_A);
    await flush();
    expect(entries.size).toBe(1);
    resetPhotoCache();
    await getPhotoBlob(URL_A);
    expect(fetchFake).toHaveBeenCalledTimes(1);
  });

  it('drops an older version of the same slot when a newer one is kept, and leaves the other slots alone', async () => {
    const { entries } = fakeStorage();
    vi.stubGlobal('fetch', vi.fn(async () => answer(200)));
    for (const url of ['/api/dashboards/v1/gym/profile/photo/front?v=1', '/api/dashboards/v1/gym/profile/photo/back?v=1', '/api/dashboards/v1/gym/profile/photo/front?v=2']) {
      await getPhotoBlob(url);
      await flush();
    }
    expect([...entries.keys()].map((href) => new URL(href).pathname.split('/').pop() + new URL(href).search).sort()).toEqual(['back?v=1', 'front?v=2']);
  });

  it('still works when the storage refuses', async () => {
    vi.stubGlobal('caches', { open: vi.fn(async () => Promise.reject(new Error('quota'))) });
    vi.stubGlobal('fetch', vi.fn(async () => answer(200)));
    await expect(getPhotoBlob(URL_A)).resolves.toBeInstanceOf(Blob);
  });
});

describe('getPhotoDataUrl', () => {
  it('gives the picture as a data address, from the same one request', async () => {
    vi.useRealTimers();
    const fetchFake = vi.fn(async () => answer(200, {}, 'abc'));
    vi.stubGlobal('fetch', fetchFake);
    const dataUrl = await getPhotoDataUrl(URL_A);
    expect(dataUrl.startsWith('data:')).toBe(true);
    await getPhotoDataUrl(URL_A);
    await getPhotoBlob(URL_A);
    expect(fetchFake).toHaveBeenCalledTimes(1);
  });
});
