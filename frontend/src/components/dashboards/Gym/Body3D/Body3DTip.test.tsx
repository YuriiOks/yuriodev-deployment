import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { DashboardLangProvider } from '../../../../context/DashboardLangProvider';
import type { MuscleId } from '../../../../services/dashboards/gymApi';
import type { HeatLevel } from '../../../../services/dashboards/gymModel';
import { LANG_STORAGE_KEY } from '../../../../services/dashboards/strings';
import Body3D from './Body3D';
import type { BodySceneOptions } from './scene';

// The hover tip of the 3D view names the exact part under the pointer before the muscle's own tip. The scene (three) is
// faked and only hands its options back, so the test can play the pointer. Everything here is invented.

const made = vi.hoisted(() => ({ options: null as null | BodySceneOptions }));

vi.mock('./scene', () => ({
  createBodyScene: vi.fn(async (options: BodySceneOptions) => {
    made.options = options;
    const noop = () => {};
    return { setData: noop, setSelected: noop, setHovered: noop, setFocus: noop, setPalette: noop, setView: noop, reset: noop, dispose: noop, setHeadPending: noop, setHeadPictures: noop };
  }),
}));
vi.mock('./bodyColors', async (original) => ({ ...(await original<typeof import('./bodyColors')>()), readBodyPalette: () => ({ none: [1, 1, 1], heat: [[1, 1, 1]], rec: [[1, 1, 1]], accent: [1, 1, 1], ink: [1, 1, 1], neutral: [1, 1, 1], bone: [1, 1, 1] }) }));

const LEVELS = { biceps: 2, lats: 1 } as unknown as Record<MuscleId, HeatLevel>;

function mount(lang: 'en' | 'ru', hovered: MuscleId) {
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  return render(
    <DashboardLangProvider>
      <Body3D levels={LEVELS} mode="load" selected={null} hovered={hovered} group={null} onHover={() => {}} onSelect={() => {}} tip={(id) => `${id} · Tue 1 Dec`} />
    </DashboardLangProvider>,
  );
}

beforeEach(() => {
  made.options = null;
  vi.stubGlobal('WebGLRenderingContext', class {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ getExtension: () => ({ loseContext() {} }) })) as unknown as HTMLCanvasElement['getContext']);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Body3D: the hover tip', () => {
  it('names the head under the pointer on its own line, then the muscle tip', async () => {
    const { container } = mount('en', 'biceps');
    await waitFor(() => expect(made.options).not.toBeNull());
    act(() => made.options?.onHover('biceps', 10, 10, 'long_head_of_biceps_brachii'));
    await waitFor(() => expect(container.textContent).toContain('Biceps, long headbiceps · Tue 1 Dec'));
  });

  it('speaks Russian when the dashboards do', async () => {
    const { container } = mount('ru', 'biceps');
    await waitFor(() => expect(made.options).not.toBeNull());
    act(() => made.options?.onHover('biceps', 10, 10, 'short_head_of_biceps_brachii'));
    await waitFor(() => expect(container.textContent).toContain('Бицепс, короткая головкаbiceps'));
  });

  it('shows the muscle tip alone for a part it has no name for', async () => {
    const { container } = mount('en', 'lats');
    await waitFor(() => expect(made.options).not.toBeNull());
    act(() => made.options?.onHover('lats', 10, 10, 'some_new_part'));
    await waitFor(() => expect(container.textContent).toContain('lats · Tue 1 Dec'));
    expect(container.textContent).not.toContain('some_new_part');
  });
});
