import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi } from '../test/dashboardsApiMock';

// The 3D body view's page-level behaviour. jsdom has no WebGL, so what can be tested here is the switch, the lazy
// loading of three and the fallback message; the scene itself is judged in a real browser (see the PR).
// Everything here is invented.

const loaded = vi.hoisted(() => ({ three: 0 }));
vi.mock('three', () => {
  loaded.three += 1;
  return {};
});
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({ GLTFLoader: class {} }));
vi.mock('three/addons/controls/OrbitControls.js', () => ({ OrbitControls: class {} }));

const muscleRow = (id: string, group: string, halfSets: number) => ({ id, group, last_day: '2026-11-20', last_workout: null, days_since: 3, weeks: [{ week_start: '2026-11-16', half_sets: 0 }, { week_start: '2026-11-23', half_sets: halfSets }] });

function renderGym(lang: 'en' | 'ru' = 'en') {
  sessionStorage.setItem('appLoaded', 'true');
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  resetStorageFallback();
  resetBootstrap();
  installFakeApi({
    gym: {
      exercises: [],
      workouts: [],
      summary: {
        as_of: '2026-11-23',
        weeks: 2,
        week_starts: ['2026-11-16', '2026-11-23'],
        current_week: { workouts: 1, work_sets: 4 },
        muscles: [muscleRow('chest', 'chest', 5), muscleRow('quads', 'legs', 0)],
        exercises: [],
      },
    },
  });
  window.history.pushState({}, '', '/dashboards/personal/health');
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const panel = async () => within(await within(screen.getByRole('main')).findByRole('region', { name: /Body map|Карта тела/ }));

describe('the 3D body view', () => {
  it('stays on the 2D map and does not load three until 3D is chosen', async () => {
    renderGym();
    const map = await panel();
    expect(await map.findByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true');
    expect(map.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('[data-muscle]')).not.toBeNull();
    expect(loaded.three).toBe(0);
  });

  it('says so, in words, when the browser has no WebGL, and keeps the muscle list', async () => {
    const user = userEvent.setup();
    renderGym();
    const map = await panel();
    await user.click(await map.findByRole('button', { name: '3D' }));
    expect(await map.findByText(/The 3D view needs WebGL/)).toBeInTheDocument();
    expect(loaded.three).toBeGreaterThan(0);
    expect(map.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
    // The keyboard and screen-reader path is the same list as ever, and the 2D figures are gone.
    expect(map.getByRole('button', { name: /^Chest\b/ })).toBeInTheDocument();
    expect(document.querySelector('[data-muscle]')).toBeNull();
  });

  it('goes back to the 2D map', async () => {
    const user = userEvent.setup();
    renderGym();
    const map = await panel();
    await user.click(await map.findByRole('button', { name: '3D' }));
    await map.findByText(/The 3D view needs WebGL/);
    await user.click(map.getByRole('button', { name: '2D' }));
    expect(document.querySelector('[data-muscle]')).not.toBeNull();
    expect(map.queryByText(/The 3D view needs WebGL/)).toBeNull();
  });

  it('speaks Russian when the language is Russian', async () => {
    const user = userEvent.setup();
    renderGym('ru');
    const map = await panel();
    await user.click(await map.findByRole('button', { name: '3D' }));
    expect(await map.findByText(/3D-виду нужен WebGL/)).toBeInTheDocument();
  });
});
