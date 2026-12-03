import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DashboardLangProvider } from '../../../../context/DashboardLangProvider';
import type { MuscleId } from '../../../../services/dashboards/gymApi';
import type { HeatLevel } from '../../../../services/dashboards/gymModel';
import type { HeadImage } from './headImage';
import GymBody from '../GymBody';
import Body3D from './Body3D';

// The real component path of the head pictures: Body3D mounted, the scene (three) and the image decoding faked, the picture loader
// returning what the test says and when. Everything here is invented.

const scenes = vi.hoisted(() => ({ made: [] as Record<string, unknown>[], waitFor: null as null | Promise<void> }));
const loads = vi.hoisted(() => ({ calls: [] as string[], release: null as null | (() => void), gate: null as null | Promise<void> }));

vi.mock('./scene', () => ({
  createBodyScene: vi.fn(async () => {
    if (scenes.waitFor) await scenes.waitFor;
    const scene = {
      log: [] as string[],
      hidden: false,
      pictures: null as unknown,
      setData: vi.fn(),
      setSelected: vi.fn(),
      setHovered: vi.fn(),
      setFocus: vi.fn(),
      setPalette: vi.fn(),
      setView: vi.fn(),
      reset: vi.fn(),
      dispose: vi.fn(),
      setHeadPending(pending: boolean) {
        scene.log.push(`pending:${pending}`);
        scene.hidden = pending;
      },
      setHeadPictures(images: { front: unknown; back: unknown; side: unknown }) {
        const any = Boolean(images.front || images.back || images.side);
        scene.log.push(any ? 'pictures' : 'none');
        scene.hidden = any;
        scene.pictures = any ? images : null;
      },
    };
    scenes.made.push(scene);
    return scene;
  }),
}));
vi.mock('./bodyColors', async (original) => ({ ...(await original<typeof import('./bodyColors')>()), readBodyPalette: () => ({ none: [1, 1, 1], heat: [[1, 1, 1]], rec: [[1, 1, 1]], accent: [1, 1, 1], ink: [1, 1, 1], neutral: [1, 1, 1], bone: [1, 1, 1] }) }));
vi.mock('./headImage', async (original) => ({
  ...(await original<typeof import('./headImage')>()),
  loadHeadImageWithRetry: vi.fn(async (url: string) => {
    loads.calls.push(url);
    if (loads.gate) await loads.gate;
    return { name: url } as unknown as HeadImage;
  }),
}));

const LEVELS = { chest: 1 } as unknown as Record<MuscleId, HeatLevel>;
const placement = { offsetX: 0, offsetY: 0, scale: 1300 };
const shape = { cutout: true, width: 4, height: 4 };
const PHOTOS = {
  front: { url: '/p/front?v=1', placement, ...shape },
  back: { url: '/p/back?v=1', placement, ...shape },
};

function mount(props: Partial<React.ComponentProps<typeof Body3D>> = {}) {
  return render(
    <DashboardLangProvider>
      <Body3D levels={LEVELS} mode="load" selected={null} hovered={null} group={null} onHover={() => {}} onSelect={() => {}} tip={() => ''} {...props} />
    </DashboardLangProvider>,
  );
}

const lastScene = () => scenes.made[scenes.made.length - 1] as { log: string[]; hidden: boolean; pictures: unknown };

beforeEach(() => {
  scenes.made.length = 0;
  scenes.waitFor = null;
  loads.calls.length = 0;
  loads.gate = null;
  vi.stubGlobal('WebGLRenderingContext', class {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ getExtension: () => ({ loseContext() {} }) })) as unknown as HTMLCanvasElement['getContext']);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Body3D: the head pictures, through the real component', () => {
  it('fetches the pictures that exist, hides the head at once and puts the pictures on when they are here', async () => {
    let release = () => {};
    loads.gate = new Promise<void>((resolve) => (release = resolve));
    mount({ headPhotos: PHOTOS });
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    expect(loads.calls.sort()).toEqual(['/p/back?v=1', '/p/front?v=1']);
    await waitFor(() => expect(lastScene().hidden).toBe(true));
    expect(lastScene().log).toContain('pending:true');
    expect(lastScene().pictures).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
    expect(lastScene().hidden).toBe(true);
  });

  it('applies the pictures when they resolve BEFORE the scene is ready', async () => {
    let makeScene = () => {};
    scenes.waitFor = new Promise<void>((resolve) => (makeScene = resolve));
    mount({ headPhotos: PHOTOS });
    await waitFor(() => expect(loads.calls).toHaveLength(2));
    await act(async () => Promise.resolve());
    await act(async () => makeScene());
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
  });

  it('applies the pictures when the scene is ready BEFORE they resolve', async () => {
    let release = () => {};
    loads.gate = new Promise<void>((resolve) => (release = resolve));
    mount({ headPhotos: PHOTOS });
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().log).toEqual(['pending:true']));
    await act(async () => release());
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
  });

  it('with no picture the model is as it is: no fetch, the head shown', async () => {
    mount({ headPhotos: null });
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().log).toEqual(['none']));
    expect(loads.calls).toEqual([]);
    expect(lastScene().hidden).toBe(false);
  });

  it('waits (head hidden, nothing fetched) while the placement list has not answered, then fetches when it does', async () => {
    const view = mount({ headPhotos: null, headPending: true });
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().hidden).toBe(true));
    expect(loads.calls).toEqual([]);
    view.rerender(
      <DashboardLangProvider>
        <Body3D levels={LEVELS} mode="load" selected={null} hovered={null} group={null} headPhotos={PHOTOS} headPending={false} onHover={() => {}} onSelect={() => {}} tip={() => ''} />
      </DashboardLangProvider>,
    );
    await waitFor(() => expect(loads.calls).toHaveLength(2));
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
  });
});

describe('GymBody: the 2D map first, then 3D', () => {
  const summary = { status: 'ready', value: { muscles: [] }, reload: async () => {}, refreshing: false, refreshFailed: false } as never;
  const page = () => (
    <DashboardLangProvider>
      <GymBody summary={summary} selected={null} onSelect={() => {}} headPhotos={PHOTOS} />
    </DashboardLangProvider>
  );

  it('switches to 3D after the pictures are long resolved (the 2D map drew them): the head is hidden, then the pictures are on it', async () => {
    const user = userEvent.setup();
    render(page());
    expect(loads.calls).toEqual([]);
    await user.click(await screen.findByRole('button', { name: '3D' }));
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
    expect(loads.calls.sort()).toEqual(['/p/back?v=1', '/p/front?v=1']);
    // The head was never shown bare: the first thing the scene was told is either "hide it" or "here are the pictures".
    expect(lastScene().log).not.toContain('none');
    expect(lastScene().hidden).toBe(true);
  });

  it('switches to 3D while the pictures are still on their way: the head stays hidden until they arrive', async () => {
    const user = userEvent.setup();
    let release = () => {};
    loads.gate = new Promise<void>((resolve) => (release = resolve));
    render(page());
    await user.click(await screen.findByRole('button', { name: '3D' }));
    await waitFor(() => expect(scenes.made).toHaveLength(1));
    await waitFor(() => expect(lastScene().hidden).toBe(true));
    expect(lastScene().pictures).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
  });

  it('switches back to 2D and to 3D again: a new scene gets the pictures too', async () => {
    const user = userEvent.setup();
    render(page());
    await user.click(await screen.findByRole('button', { name: '3D' }));
    await waitFor(() => expect(lastScene()?.pictures).not.toBeNull());
    await user.click(screen.getByRole('button', { name: '2D' }));
    await user.click(screen.getByRole('button', { name: '3D' }));
    await waitFor(() => expect(scenes.made).toHaveLength(2));
    await waitFor(() => expect(lastScene().pictures).not.toBeNull());
  });
});
