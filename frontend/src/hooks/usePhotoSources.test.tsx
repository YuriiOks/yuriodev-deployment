import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePhotoSources } from './usePhotoSources';

// Invented: the shared photo cache is faked, so nothing is fetched; the addresses are made up.

const cache = vi.hoisted(() => ({ persistent: true, answers: new Map<string, { resolve: (v: string) => void; reject: () => void }>(), asked: [] as string[] }));
vi.mock('../services/dashboards/photoCache', () => ({
  persistentPhotoCache: () => cache.persistent,
  getPhotoDataUrl: (url: string) => {
    cache.asked.push(url);
    return new Promise<string>((resolve, reject) => cache.answers.set(url, { resolve, reject: () => reject(new Error('no')) }));
  },
}));

const photos = {
  front: { url: '/p/front?v=1', tag: 'f' },
  back: { url: '/p/back?v=1', tag: 'b' },
};

beforeEach(() => {
  cache.persistent = true;
  cache.answers.clear();
  cache.asked.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe('usePhotoSources', () => {
  it('asks for every picture at once, shows none until it is here (a plain head, no request of the browser\'s own), then shows its bytes', async () => {
    const { result } = renderHook(() => usePhotoSources(photos));
    expect(cache.asked.sort()).toEqual(['/p/back?v=1', '/p/front?v=1']);
    expect(result.current).toEqual({});
    await act(async () => cache.answers.get('/p/front?v=1')!.resolve('data:image/png;base64,AAA='));
    expect(result.current).toEqual({ front: { url: 'data:image/png;base64,AAA=', tag: 'f' } });
    await act(async () => cache.answers.get('/p/back?v=1')!.resolve('data:image/png;base64,BBB='));
    expect(Object.keys(result.current ?? {}).sort()).toEqual(['back', 'front']);
  });

  it('falls back to the address as it was when a picture cannot be read, so the browser tries by itself', async () => {
    const { result } = renderHook(() => usePhotoSources(photos));
    await act(async () => cache.answers.get('/p/front?v=1')!.reject());
    expect(result.current).toEqual({ front: photos.front });
  });

  it('does not ask again on a re-render with the same pictures, and asks for a new version', async () => {
    const { rerender } = renderHook(({ list }) => usePhotoSources(list), { initialProps: { list: photos } });
    rerender({ list: { ...photos } });
    expect(cache.asked).toHaveLength(2);
    rerender({ list: { ...photos, front: { url: '/p/front?v=2', tag: 'f2' } } });
    expect(cache.asked).toContain('/p/front?v=2');
  });

  it('gives the pictures back as they came where they cannot be kept', () => {
    cache.persistent = false;
    const { result } = renderHook(() => usePhotoSources(photos));
    expect(result.current).toBe(photos);
    expect(cache.asked).toEqual([]);
  });

  it('gives null for no pictures', () => {
    const { result } = renderHook(() => usePhotoSources(null));
    expect(result.current).toBeNull();
  });
});
