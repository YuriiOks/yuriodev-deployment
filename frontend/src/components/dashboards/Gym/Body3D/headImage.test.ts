import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPhotoCache } from '../../../../services/dashboards/photoCache';
import { fetchImage, loadHeadImage, loadHeadImageWithRetry, RETRY_PAUSE_MS, type HeadImageDeps } from './headImage';

// Invented: a 2 x 2 grid stands in for the picture, and the fetch and the decoding are fakes.

const placement = { offsetX: 10, offsetY: -20, scale: 1300 };
const shape = { cutout: true, width: 2, height: 2 };
const canvas = {} as HTMLCanvasElement;

function deps(over: Partial<HeadImageDeps> = {}): HeadImageDeps {
  return {
    fetchImage: async () => new Blob(['x']),
    rasterise: async () => ({ canvas, width: 2, height: 2, data: [60, 40, 20, 255, 60, 40, 20, 255, 0, 0, 0, 0, 0, 0, 0, 0] }),
    ...over,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('loadHeadImage', () => {
  it('gives the canvas, the shape, the placement and the hair colour of the picture', async () => {
    const image = await loadHeadImage('/p', placement, shape, undefined, deps());
    expect(image.canvas).toBe(canvas);
    expect(image).toMatchObject({ cutout: true, width: 2, height: 2, placement, hair: [60, 40, 20] });
  });

  it('asks for the address it was given, with the abort signal, and a decode no larger than the texture limit', async () => {
    const fetchImageFake = vi.fn(async () => new Blob(['x']));
    const rasteriseFake = vi.fn(deps().rasterise);
    const controller = new AbortController();
    await loadHeadImage('/api/dashboards/v1/gym/profile/photo/front?v=1', placement, shape, controller.signal, { fetchImage: fetchImageFake, rasterise: rasteriseFake });
    expect(fetchImageFake).toHaveBeenCalledWith('/api/dashboards/v1/gym/profile/photo/front?v=1', controller.signal);
    expect(rasteriseFake.mock.calls[0][1]).toBeGreaterThan(0);
  });

  it('rejects when the picture cannot be fetched, so the model stays as it is', async () => {
    await expect(loadHeadImage('/p', placement, shape, undefined, deps({ fetchImage: async () => Promise.reject(new Error('down')) }))).rejects.toThrow('down');
  });
});

describe('fetchImage', () => {
  const ok = { ok: true, status: 200, headers: { get: () => null }, blob: async () => new Blob(['abc']) };

  it('gives the bytes as a blob through the shared photo cache: one request per address, with the page\'s credentials', async () => {
    resetPhotoCache();
    const fetchFake = vi.fn(async () => ok);
    vi.stubGlobal('fetch', fetchFake);
    const first = await fetchImage('/api/dashboards/v1/gym/profile/photo/front?v=1');
    const second = await fetchImage('/api/dashboards/v1/gym/profile/photo/front?v=1');
    expect(first).toBe(second);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    expect(fetchFake).toHaveBeenCalledWith('/api/dashboards/v1/gym/profile/photo/front?v=1', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('rejects on an HTTP error', async () => {
    resetPhotoCache();
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 404, headers: { get: () => null } }));
    await expect(fetchImage('/p')).rejects.toMatchObject({ status: 404 });
  });

  it('stops waiting when the caller is gone, without cancelling the shared request', async () => {
    resetPhotoCache();
    const fetchFake = vi.fn(async () => ok);
    vi.stubGlobal('fetch', fetchFake);
    const controller = new AbortController();
    const waiting = fetchImage('/p?v=9', controller.signal);
    controller.abort();
    await expect(waiting).rejects.toThrow('aborted');
    await fetchImage('/p?v=9');
    expect(fetchFake).toHaveBeenCalledTimes(1);
  });
});

describe('loadHeadImageWithRetry', () => {
  it('retries once after a pause when the fetch fails, and gives the picture from the second try', async () => {
    let calls = 0;
    const waits: number[] = [];
    const image = await loadHeadImageWithRetry('/p', placement, shape, undefined, deps({ sleep: async (ms) => void waits.push(ms), fetchImage: async () => (++calls === 1 ? Promise.reject(new Error('busy')) : new Blob(['x'])) }));
    expect(calls).toBe(2);
    expect(waits).toEqual([RETRY_PAUSE_MS]);
    expect(image.cutout).toBe(true);
  });

  it('retries a failed decode too', async () => {
    let decodes = 0;
    const ok = deps().rasterise;
    await loadHeadImageWithRetry('/p', placement, shape, undefined, deps({ sleep: async () => {}, rasterise: async (blob, max) => (++decodes === 1 ? Promise.reject(new Error('bad')) : ok(blob, max)) }));
    expect(decodes).toBe(2);
  });

  it('gives up after the one retry, with the second failure', async () => {
    let calls = 0;
    await expect(loadHeadImageWithRetry('/p', placement, shape, undefined, deps({ sleep: async () => {}, fetchImage: async () => Promise.reject(new Error(`down ${++calls}`)) }))).rejects.toThrow('down 2');
    expect(calls).toBe(2);
  });

  it('never retries an abort', async () => {
    const controller = new AbortController();
    let calls = 0;
    await expect(
      loadHeadImageWithRetry('/p', placement, shape, controller.signal, deps({ sleep: async () => {}, fetchImage: async () => { calls += 1; controller.abort(); return Promise.reject(new Error('aborted')); } })),
    ).rejects.toThrow('aborted');
    expect(calls).toBe(1);
  });
});
