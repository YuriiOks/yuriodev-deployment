import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPhotoBlob, resetPhotoCache } from './photoCache';

// Invented: a fake fetch answers with made-up statuses; no picture is involved.

const answer = (status: number, headers: Record<string, string> = {}, bytes = 'x') => ({ ok: status >= 200 && status < 300, status, headers: { get: (name: string) => headers[name] ?? null }, blob: async () => new Blob([bytes]) });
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
});
