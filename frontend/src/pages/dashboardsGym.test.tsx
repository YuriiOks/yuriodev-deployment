import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type GymData } from '../test/dashboardsApiMock';
import { prepareImage } from '../components/dashboards/Gym/photoImage';

// The browser's canvas is not in jsdom: choosing a file gives a tiny invented picture instead.
vi.mock('../components/dashboards/Gym/photoImage', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/dashboards/Gym/photoImage')>();
  return { ...original, prepareImage: vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/jpeg' }), dataUrl: 'data:image/jpeg;base64,eA==', hasAlpha: false, width: 576, height: 768 })) };
});

// Everything here is invented: a made-up lifter, made-up workouts and weights.

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const main = () => screen.getByRole('main');
const PATH = '/dashboards/personal/gym';

const exercise = (id: string, name: string, equipment: string, perSide: boolean, muscles: { muscle: string; role: string }[]) => ({
  id,
  name,
  equipment,
  per_side: perSide,
  bar_g: null,
  note: null,
  archived: false,
  muscles,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
});

const set = (id: string, weight: number | null, reps: number | null, extra: Record<string, unknown> = {}) => ({ id, position: 0, weight_g: weight, level: null, reps, warmup: false, note: null, ...extra });

const entry = (id: string, exerciseId: string, name: string, setup: string | null, sets: Record<string, unknown>[]) => ({ id, exercise_id: exerciseId, exercise_name: name, position: 0, setup, feel: null, note: null, sets });

const workout = (id: string, day: string, title: string | null, feel: number | null, entries: Record<string, unknown>[]) => ({
  id,
  day,
  title,
  note: null,
  feel,
  entries,
  created_at: `${day}T18:00:00Z`,
  updated_at: `${day}T18:00:00Z`,
});

const week = (start: string, half: number) => ({ week_start: start, half_sets: half });

const lastWorkout = (id: string, day: string, kind: string, title: string | null) => ({ id, day, kind, title });

const muscleRow = (id: string, group: string, lastDay: string | null, daysSince: number | null, last: number, workoutOf: ReturnType<typeof lastWorkout> | null = null) => ({ id, group, last_day: lastDay, last_workout: workoutOf, days_since: daysSince, weeks: [week('2026-11-16', 0), week('2026-11-23', last)] });

const W1 = workout('w-2', '2026-11-20', 'Push day', 4, [
  entry('w-2-e0', 'chest-press-machine', 'Chest press machine', 'Seat 4', [set('w-2-e0s0', 20000, 12, { warmup: true }), set('w-2-e0s1', 40000, 10), set('w-2-e0s2', 42500, 8)]),
  entry('w-2-e1', 'crunches', 'Crunches', null, [set('w-2-e1s0', null, 20)]),
  entry('w-2-e2', 'leg-press', 'Leg press', null, [set('w-2-e2s0', 60000, 10)]),
]);
const W0 = workout('w-1', '2026-11-13', null, null, [entry('w-1-e0', 'pec-fly-machine', 'Pec fly machine', null, [set('w-1-e0s0', 35000, 12)])]);

const point = (day: string, extra: Record<string, unknown>) => ({ day, top_weight_g: null, top_level: null, top_reps: null, volume_g: 0, body_weight_g: null, total_reps: 0, ...extra });

const absDetail = {
  id: 'abs',
  group: 'core',
  as_of: '2026-11-23',
  last_day: '2026-11-22',
  days_since: 1,
  week_starts: ['2026-11-16', '2026-11-23'],
  weeks: [week('2026-11-16', 3), week('2026-11-23', 2)],
  exercises: [
    { id: 'crunches', name: 'Crunches', equipment: 'bodyweight', per_side: false, bar_g: null, role: 'primary', last_day: '2026-11-22', last_sets: [{ weight_g: null, level: null, reps: 20 }, { weight_g: null, level: null, reps: 18 }] },
    { id: 'plank', name: 'Plank', equipment: 'bodyweight', per_side: false, bar_g: null, role: 'secondary', last_day: null, last_sets: [] },
  ],
};

const tricepsDetail = {
  id: 'triceps',
  group: 'arms',
  as_of: '2026-11-23',
  last_day: '2026-11-20',
  days_since: 3,
  week_starts: ['2026-11-16', '2026-11-23'],
  weeks: [week('2026-11-16', 4), week('2026-11-23', 2)],
  exercises: [{ id: 'triceps-dips', name: 'Triceps dips', equipment: 'bodyweight', per_side: false, bar_g: null, role: 'primary', last_day: '2026-11-20', last_sets: [{ weight_g: 10000, level: null, reps: 8 }] }],
};

function gym(overrides: Partial<GymData> = {}): GymData {
  return {
    exercises: [
      exercise('chest-press-machine', 'Chest press machine', 'machine', false, [
        { muscle: 'chest', role: 'primary' },
        { muscle: 'triceps', role: 'secondary' },
      ]),
      exercise('pec-fly-machine', 'Pec fly machine', 'machine', false, [{ muscle: 'chest', role: 'primary' }]),
      exercise('incline-dumbbell-press', 'Incline dumbbell press', 'dumbbell', true, [{ muscle: 'chest', role: 'primary' }]),
      exercise('triceps-dips', 'Triceps dips', 'bodyweight', false, [{ muscle: 'triceps', role: 'primary' }]),
      exercise('crunches', 'Crunches', 'bodyweight', false, [{ muscle: 'abs', role: 'primary' }]),
      exercise('leg-press', 'Leg press', 'machine', true, [{ muscle: 'quads', role: 'primary' }]),
    ],
    workouts: [structuredClone(W1), structuredClone(W0)],
    bodyWeights: [],
    muscles: { abs: structuredClone(absDetail), triceps: structuredClone(tricepsDetail) },
    summary: {
      as_of: '2026-11-23',
      weeks: 2,
      week_starts: ['2026-11-16', '2026-11-23'],
      current_week: { workouts: 2, work_sets: 19 },
      muscles: [
        muscleRow('chest', 'chest', '2026-11-20', 3, 5, lastWorkout('w-2', '2026-11-20', 'strength', 'Push day')),
        muscleRow('triceps', 'arms', '2026-11-20', 3, 2, lastWorkout('w-2', '2026-11-20', 'strength', 'Push day')),
        muscleRow('abs', 'core', '2026-11-22', 1, 2, lastWorkout('w-3', '2026-11-22', 'strength', null)),
        muscleRow('quads', 'legs', null, null, 0),
      ],
      exercises: [
        {
          id: 'chest-press-machine',
          name: 'Chest press machine',
          equipment: 'machine',
          per_side: false,
          bar_g: null,
          last_day: '2026-11-20',
          workouts: 2,
          best_set: { day: '2026-11-20', weight_g: 42500, level: null, reps: 8 },
          est_1rm_g: 53833,
          series: [point('2026-11-13', { top_weight_g: 40000, top_reps: 8, volume_g: 640000, total_reps: 16 }), point('2026-11-20', { top_weight_g: 42500, top_reps: 8, volume_g: 740000, total_reps: 18 })],
        },
        {
          id: 'incline-dumbbell-press',
          name: 'Incline dumbbell press',
          equipment: 'dumbbell',
          per_side: true,
          bar_g: null,
          last_day: '2026-11-16',
          workouts: 1,
          best_set: { day: '2026-11-16', weight_g: 17500, level: null, reps: 10 },
          est_1rm_g: 23333,
          series: [point('2026-11-16', { top_weight_g: 17500, top_reps: 10, volume_g: 350000, total_reps: 20 })],
        },
        {
          id: 'leg-press',
          name: 'Leg press',
          equipment: 'machine',
          per_side: true,
          bar_g: 40000,
          last_day: '2026-11-15',
          workouts: 2,
          best_set: { day: '2026-11-15', weight_g: 50000, level: null, reps: 10 },
          est_1rm_g: 186667,
          series: [point('2026-11-08', { top_weight_g: 45000, top_reps: 10, volume_g: 1300000 }), point('2026-11-15', { top_weight_g: 50000, top_reps: 10, volume_g: 1400000 })],
        },
        {
          id: 'sled-press',
          name: 'Sled press',
          equipment: 'machine',
          per_side: true,
          bar_g: null,
          last_day: '2026-11-14',
          workouts: 1,
          best_set: { day: '2026-11-14', weight_g: 40000, level: null, reps: 10 },
          est_1rm_g: 53333,
          series: [point('2026-11-14', { top_weight_g: 40000, top_reps: 10, volume_g: 800000 })],
        },
        {
          id: 'pec-fly-machine',
          name: 'Pec fly machine',
          equipment: 'machine',
          per_side: false,
          bar_g: null,
          last_day: '2026-11-13',
          workouts: 2,
          best_set: { day: '2026-11-13', weight_g: null, level: 9, reps: 10 },
          est_1rm_g: null,
          series: [point('2026-11-06', { top_level: 9, top_reps: 10 }), point('2026-11-13', { top_level: 6, top_reps: 12 })],
        },
      ],
    },
    ...overrides,
  };
}

function setup(options: FakeApiOptions = {}, lang: 'ru' | 'en' = 'en'): FakeApi {
  sessionStorage.setItem('appLoaded', 'true');
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  resetStorageFallback();
  resetBootstrap();
  return installFakeApi({ ...options, gym: { ...gym(), ...options.gym } });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const panel = async (name: string) => within(await within(main()).findByRole('region', { name }));

/** Types the name into the exercise combobox of the log panel, chooses its row and gives back the entry that appeared. */
const pick = async (log: Awaited<ReturnType<typeof panel>>, user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.type(await log.findByRole('combobox', { name: 'Add an exercise' }), name);
  await user.click(await log.findByRole('option', { name: new RegExp(`^${name}`) }));
  return within(log.getByRole('group', { name }));
};

describe('the Gym page: what it shows', () => {
  it('shows the last workout with its sets as weight x reps chips', async () => {
    setup();
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByRole('heading', { level: 3, name: 'Chest press machine' })).toBeInTheDocument();
    expect(last.getByText('42.5 × 8')).toBeInTheDocument();
    expect(last.getByText('40 × 10')).toBeInTheDocument();
    // A warm-up is told by a word, and a bodyweight set is its reps alone.
    expect(last.getByText('20 × 12').closest('li')).toHaveTextContent('warm-up');
    expect(last.getByText('20')).toBeInTheDocument();
    expect(last.getByText('Setup: Seat 4')).toBeInTheDocument();
    expect(last.getByText('Feel 4 of 5')).toBeInTheDocument();
    expect(last.getByText(/20 Nov/)).toBeInTheDocument();
  });

  it('calls a plate-loaded per-side weight per side, and only a dumbbell\'s per hand', async () => {
    setup({ gym: { workouts: [workout('w-3', '2026-11-21', null, null, [entry('a', 'leg-press', 'Leg press', null, [set('a0', 60000, 10)]), entry('b', 'incline-dumbbell-press', 'Incline dumbbell press', null, [set('b0', 20000, 10)])])] } as Partial<GymData> });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByRole('heading', { level: 3, name: 'Leg press per side' })).toBeInTheDocument();
    expect(last.getByRole('heading', { level: 3, name: 'Incline dumbbell press per hand' })).toBeInTheDocument();
  });

  it('says so when there is no workout yet', async () => {
    setup({ gym: { workouts: [] } as Partial<GymData> });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByText('No workouts yet. Log the first one below.')).toBeInTheDocument();
  });

  it('draws both sides of the figure with every muscle once, hatched when it has nothing, and lists them with their figures', async () => {
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    const chest = await map.findByRole('button', { name: /Chest.*2\.5 sets/ });
    expect(chest).toHaveAttribute('aria-pressed', 'false');
    expect(map.getByRole('button', { name: /Triceps.*1 sets/ })).toBeInTheDocument();
    expect(map.getByRole('button', { name: /Quads.*0 sets/ })).toBeInTheDocument();
    const shapes = Array.from(container.querySelectorAll('[data-muscle]'));
    expect(new Set(shapes.map((shape) => shape.getAttribute('data-muscle'))).size).toBe(25);
    expect(container.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(2);
    // Chest: 5 half-sets is the first step of the load scale; quads: none, the calm neutral (level 0, no colour of its own on the element: the style gives it a dashed edge).
    expect(shapes.find((shape) => shape.getAttribute('data-muscle') === 'chest')).toHaveAttribute('data-level', '1');
    const quads = shapes.find((shape) => shape.getAttribute('data-muscle') === 'quads');
    expect(quads).toHaveAttribute('data-level', '0');
    expect(quads?.hasAttribute('fill')).toBe(false);
    // The scale is named in words.
    const legend = map.getByRole('list', { name: 'Scale' });
    expect(within(legend).getByText('none')).toBeInTheDocument();
    expect(within(legend).getByText('15+')).toBeInTheDocument();
  });

  it('draws a muscle as several parts on both sides, and every part of one muscle lights together', async () => {
    const user = userEvent.setup();
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    await map.findByRole('button', { name: /^Chest.+/ });
    // Several paths per muscle (parts and both sides), more than one per view for the big ones.
    expect(container.querySelectorAll('[data-muscle="quads"]').length).toBeGreaterThanOrEqual(8);
    expect(container.querySelectorAll('[data-muscle="traps"]').length).toBeGreaterThanOrEqual(8);
    expect(container.querySelectorAll('[data-muscle="upper_chest"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('[data-muscle="shins"]').length).toBeGreaterThanOrEqual(2);
    await user.hover(map.getByRole('button', { name: /Quads/ }));
    const hot = Array.from(container.querySelectorAll('[data-muscle="quads"]'));
    expect(hot.every((path) => path.getAttribute('data-hot') === 'true')).toBe(true);
    // The new muscles are listed too.
    for (const name of ['Upper chest', 'Rotator cuff', 'Neck', 'Traps', 'Serratus', 'Hip flexors', 'Abductors', 'Shins']) {
      expect(map.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument();
    }
  }, 20000);

  it('paints the head above every neck muscle, in both views', async () => {
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    await map.findByRole('button', { name: /^Chest.+/ });
    for (const id of ['front', 'back']) {
      const figure = container.querySelector(`div[data-view="${id}"]`) as Element;
      const neck = Array.from(figure.querySelectorAll('[data-muscle="neck"]'));
      const covers = Array.from(figure.querySelectorAll('[data-layer="cover"] path'));
      expect(neck.length).toBeGreaterThan(0);
      expect(covers.length).toBe(4);
      for (const cover of covers) for (const muscle of neck) expect(muscle.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  }, 20000);

  it('shows one view at a time, zooms, and dims the muscles outside a chosen group', async () => {
    const user = userEvent.setup();
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    await map.findByRole('button', { name: /^Chest.+/ });
    expect(container.querySelectorAll('[data-view="front"]').length).toBeGreaterThan(0);
    await user.click(within(map.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Back' }));
    expect(container.querySelector('div[data-view="front"]')).toBeNull();
    expect(container.querySelector('[data-muscle="rotator_cuff"]')).not.toBeNull();
    expect(container.querySelector('[data-muscle="shins"]')).toBeNull();
    await user.click(map.getByRole('button', { name: 'Front' }));
    expect(container.querySelector('[data-muscle="shins"]')).not.toBeNull();
    await user.click(map.getByRole('button', { name: 'Both' }));

    const svg = () => container.querySelector('div[data-view] svg') as SVGSVGElement;
    expect(svg().getAttribute('viewBox')).toBe('0.00 0.00 200.00 420.00');
    await user.click(map.getByRole('button', { name: 'Zoom in' }));
    expect(svg().getAttribute('viewBox')).toBe('33.33 70.00 133.33 280.00');
    await user.click(map.getByRole('button', { name: 'Reset' }));
    expect(svg().getAttribute('viewBox')).toBe('0.00 0.00 200.00 420.00');

    const chips = map.getByRole('group', { name: 'Muscle group' });
    await user.click(within(chips).getByRole('button', { name: 'Legs' }));
    expect(within(chips).getByRole('button', { name: 'Legs' })).toHaveAttribute('aria-pressed', 'true');
    expect((container.querySelector('[data-muscle="quads"]') as Element).parentElement).toHaveAttribute('data-dim', 'false');
    expect((container.querySelector('[data-muscle="chest"]') as Element).parentElement).toHaveAttribute('data-dim', 'true');
    await user.click(within(chips).getByRole('button', { name: 'All' }));
    expect((container.querySelector('[data-muscle="chest"]') as Element).parentElement).toHaveAttribute('data-dim', 'false');
  }, 20000);

  it('names the muscles beside the figure with leader lines when asked', async () => {
    const user = userEvent.setup();
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    await map.findByRole('button', { name: /^Chest.+/ });
    expect(container.querySelectorAll('div[data-view] line').length).toBe(0);
    await user.click(map.getByRole('button', { name: 'Names' }));
    // One leader per muscle of each view.
    expect(container.querySelectorAll('div[data-view] line').length).toBeGreaterThanOrEqual(25);
    expect(container.querySelector('div[data-view] svg')?.getAttribute('viewBox')).toBe('-70.00 0.00 340.00 420.00');
  }, 20000);

  it('switches to the days since each muscle was trained, with its own scale', async () => {
    const user = userEvent.setup();
    const { container } = (() => {
      setup();
      return renderAt(PATH);
    })();
    const map = await panel('Body map');
    await user.click(await map.findByRole('button', { name: 'Recovery' }));
    expect(map.getByRole('button', { name: 'Recovery' })).toHaveAttribute('aria-pressed', 'true');
    expect(map.getByRole('button', { name: /Chest.*3 days ago/ })).toBeInTheDocument();
    expect(map.getByRole('button', { name: /Abs.*1 day ago/ })).toBeInTheDocument();
    expect(map.getByRole('button', { name: /Quads.*never/ })).toBeInTheDocument();
    const legend = map.getByRole('list', { name: 'Scale' });
    expect(within(legend).getByText('never trained')).toBeInTheDocument();
    expect(within(legend).getByText('14+ days')).toBeInTheDocument();
    // Abs, yesterday, is the freshest step; chest, three days, the next.
    expect(container.querySelector('[data-muscle="abs"]')).toHaveAttribute('data-level', '5');
    expect(container.querySelector('[data-muscle="chest"]')).toHaveAttribute('data-level', '4');
    expect(container.querySelector('[data-muscle="quads"]')).toHaveAttribute('data-level', '0');
    expect(container.querySelector('[data-mode="recovery"]')).not.toBeNull();
  });

  it('starts the muscle panel on the muscle trained last and changes it when a muscle is clicked, on the figure or in the list', async () => {
    const user = userEvent.setup();
    const api = setup();
    const { container } = renderAt(PATH);
    const detail = await panel('Muscle');
    expect(await detail.findByText('Crunches')).toBeInTheDocument();
    expect(api.callsTo('GET', '/gym/muscles/abs')).toHaveLength(1);
    expect(detail.getByText('Abs')).toBeInTheDocument();
    expect(detail.getByText('Trained 1 day ago (22 Nov)')).toBeInTheDocument();
    // The sets of the last time, and an exercise never done.
    expect(detail.getByText('20')).toBeInTheDocument();
    expect(detail.getByText('18')).toBeInTheDocument();
    expect(detail.getByText('not done yet')).toBeInTheDocument();
    // The weeks as a list with a name for each bar.
    const bars = detail.getByRole('list', { name: 'Sets per week, last 2' });
    expect(within(bars).getByRole('listitem', { name: 'week of 16 Nov: 1.5 sets' })).toBeInTheDocument();
    expect(within(bars).getByRole('listitem', { name: 'this week: 1 sets' })).toBeInTheDocument();

    const map = await panel('Body map');
    expect(map.getByRole('button', { name: /Abs/ })).toHaveAttribute('aria-pressed', 'true');
    await user.click(map.getByRole('button', { name: /Triceps/ }));
    expect(await detail.findByText('Triceps dips')).toBeInTheDocument();
    expect(detail.getByText('10 × 8')).toBeInTheDocument();
    expect(api.callsTo('GET', '/gym/muscles/triceps')).toHaveLength(1);
    expect(map.getByRole('button', { name: /Triceps/ })).toHaveAttribute('aria-pressed', 'true');

    // The figure itself is clickable too, and the figure's muscle is marked as chosen.
    fireEvent.click(container.querySelector('[data-muscle="abs"]') as Element);
    expect(await detail.findByText('Crunches')).toBeInTheDocument();
    expect(container.querySelector('[data-muscle="abs"]')).toHaveAttribute('data-selected', 'true');
    expect(container.querySelector('[data-muscle="triceps"]')).toHaveAttribute('data-selected', 'false');
  });

  it('names the figure under the pointer in a tip and lights the region while a list item has focus', async () => {
    const user = userEvent.setup();
    setup();
    const { container } = renderAt(PATH);
    const map = await panel('Body map');
    await user.hover(await map.findByRole('button', { name: /^Chest.+/ }));
    expect(container.querySelector('[data-muscle="chest"]')).toHaveAttribute('data-hot', 'true');
    // Name, the day it was last trained and the kind and title of that workout; no set counts.
    expect(map.getByText(/^Chest · .*20 Nov · Strength, Push day$/)).toBeInTheDocument();
    expect(map.queryByText(/^Chest · .*sets/)).toBeNull();
    await user.unhover(map.getByRole('button', { name: /^Chest.+/ }));
    expect(container.querySelector('[data-muscle="chest"]')).toHaveAttribute('data-hot', 'false');
    // A workout without a title says only its kind.
    await user.hover(map.getByRole('button', { name: /Abs/ }));
    expect(map.getByText(/^Abs · .*22 Nov · Strength$/)).toBeInTheDocument();
    await user.unhover(map.getByRole('button', { name: /Abs/ }));
    fireEvent.focus(map.getByRole('button', { name: /Quads/ }));
    expect(map.getByText('Quads · never trained')).toBeInTheDocument();
    expect(container.querySelector('[data-muscle="quads"]')).toHaveAttribute('data-hot', 'true');
  }, 20000);

  it('summarises the week: workouts, work sets, muscles hit and the neglected ones', async () => {
    setup();
    renderAt(PATH);
    const week = await panel('This week');
    const tile = (label: RegExp) => week.getByText(label).parentElement as HTMLElement;
    expect(await week.findByText('workouts')).toBeInTheDocument();
    expect(tile(/^workouts$/)).toHaveTextContent('2');
    expect(tile(/^work sets$/)).toHaveTextContent('19');
    expect(tile(/muscles hit of 25/)).toHaveTextContent('3');
    expect(tile(/neglected 7\+ days/)).toHaveTextContent('1');
    expect(week.getByText('Quads: never')).toBeInTheDocument();
    expect(week.getByText(/^\d+ \w+ - \d+ \w+$/)).toHaveTextContent('23 Nov - 29 Nov');
  });

  it('shows the latest body weight and the change, and logs today\'s as exact grams', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { bodyWeights: [{ day: '2026-11-20', weight_g: 80400 }, { day: '2026-11-10', weight_g: 81000 }] } as Partial<GymData> });
    renderAt(PATH);
    const week = await panel('This week');
    expect(await week.findByText('80.4 kg')).toBeInTheDocument();
    expect(week.getByText('on 20 Nov · -0.6 kg since 10 Nov')).toBeInTheDocument();
    await user.click(week.getByRole('button', { name: 'Log' }));
    expect(await week.findByRole('alert')).toHaveTextContent('Weight in kilograms, 20 to 500');
    await user.type(week.getByLabelText('Weight today, kg'), '5');
    await user.click(week.getByRole('button', { name: 'Log' }));
    expect(await week.findByRole('alert')).toHaveTextContent('Weight in kilograms, 20 to 500');
    await user.clear(week.getByLabelText('Weight today, kg'));
    await user.type(week.getByLabelText('Weight today, kg'), '79,5');
    await user.click(week.getByRole('button', { name: 'Log' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/body-weight')).toHaveLength(1));
    const sent = api.callsTo('POST', '/gym/body-weight')[0].body as { day: string; weight_g: number };
    expect(sent.weight_g).toBe(79500);
    expect(sent.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The summary is asked for again: the volumes of bodyweight exercises use it.
    await waitFor(() => expect(api.callsTo('GET', '/gym/summary').length).toBeGreaterThan(1));
    expect(await week.findByText('79.5 kg')).toBeInTheDocument();
  });

  it('shows the progress of the exercise trained last, and of another one picked', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const progress = await panel('Progress');
    expect(await progress.findByRole('combobox', { name: 'Exercise' })).toHaveValue('chest-press-machine');
    expect(progress.getByText('42.5 kg × 8')).toBeInTheDocument();
    // The estimate is shown to two decimals.
    expect(progress.getByText('53.83 kg')).toBeInTheDocument();
    const charts = progress.getAllByRole('img');
    expect(charts).toHaveLength(2);
    expect(charts[0]).toHaveAccessibleName(/Top weight per workout, kg: 2 workouts, from 13 Nov to 20 Nov, first 40 kg, last 42.5 kg/);
    expect(charts[1]).toHaveAccessibleName(/Volume per workout, kg: 2 workouts/);
    await user.selectOptions(progress.getByRole('combobox', { name: 'Exercise' }), 'incline-dumbbell-press');
    expect(progress.getByText('23.33 kg (per hand)')).toBeInTheDocument();
    expect(progress.getByText('17.5 kg × 10')).toBeInTheDocument();
  });

  it('says a lone workout has no line yet instead of drawing a dot, and draws the line from the second', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const progress = await panel('Progress');
    await user.selectOptions(await progress.findByRole('combobox', { name: 'Exercise' }), 'sled-press');
    expect(progress.queryAllByRole('img')).toHaveLength(0);
    expect(progress.getAllByText('One workout so far (40 kg, 14 Nov). The line starts with the second one.').length).toBeGreaterThan(0);
    expect(progress.getByText('One workout so far (800 kg, 14 Nov). The line starts with the second one.')).toBeInTheDocument();
    expect(progress.getByText('53.33 kg (per side)')).toBeInTheDocument();
    await user.selectOptions(progress.getByRole('combobox', { name: 'Exercise' }), 'leg-press');
    expect(progress.getAllByRole('img')).toHaveLength(2);
  });

  it('says whether the bar is in the estimate, and charts the level of a machine with no kilograms', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const progress = await panel('Progress');
    await user.selectOptions(await progress.findByRole('combobox', { name: 'Exercise' }), 'leg-press');
    expect(progress.getByText('186.67 kg (with the 40 kg bar)')).toBeInTheDocument();
    await user.selectOptions(progress.getByRole('combobox', { name: 'Exercise' }), 'pec-fly-machine');
    // The best set is the highest level (9), not the first or the last.
    expect(progress.getByText('lvl 9 × 10')).toBeInTheDocument();
    const charts = progress.getAllByRole('img');
    expect(charts[0]).toHaveAccessibleName(/Top level per workout: 2 workouts, from 6 Nov to 13 Nov, first 9, last 6/);
  });

  it('draws the body weight as a line once there are two entries', async () => {
    setup({ gym: { bodyWeights: [{ day: '2026-11-20', weight_g: 80400 }, { day: '2026-11-10', weight_g: 81000 }] } as Partial<GymData> });
    renderAt(PATH);
    const progress = await panel('Progress');
    expect(await progress.findByRole('img', { name: /Body weight per entry, kg: 2 entries, from 10 Nov to 20 Nov, first 81 kg, last 80.4 kg/ })).toBeInTheDocument();
  });

  it('says so when no exercise has sets yet', async () => {
    setup({ gym: { summary: { as_of: '2026-11-23', weeks: 8, week_starts: [], muscles: [], exercises: [] } } as Partial<GymData> });
    renderAt(PATH);
    const progress = await panel('Progress');
    expect(await progress.findByText('Log a workout and its progress shows here.')).toBeInTheDocument();
  });

  it('lists the history, opens a row to its sets and loads more', async () => {
    const user = userEvent.setup();
    setup({ gym: { workouts: [structuredClone(W1)], more: [structuredClone(W0)] } as Partial<GymData> });
    renderAt(PATH);
    const history = await panel('History');
    const toggle = await history.findByRole('button', { name: 'Show the sets of 20 Nov 2026' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(history.getByText('Push day')).toBeInTheDocument();
    await user.click(toggle);
    expect(history.getByRole('button', { name: 'Hide the sets of 20 Nov 2026' })).toHaveAttribute('aria-expanded', 'true');
    expect(history.getByText('42.5 × 8')).toBeInTheDocument();
    await user.click(history.getByRole('button', { name: 'Load more' }));
    expect(await history.findByRole('button', { name: 'Show the sets of 13 Nov 2026' })).toBeInTheDocument();
    expect(history.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a retry line in each block that cannot be read', async () => {
    setup({ fail: ['gym'] });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByRole('alert')).toHaveTextContent('Could not load the last workout.');
    const map = await panel('Body map');
    expect(await map.findByRole('alert')).toHaveTextContent('Could not load the muscles.');
    const week = await panel('This week');
    expect((await week.findAllByRole('alert')).map((alert) => alert.textContent).join(' ')).toContain('Could not load the week.');
  });

  it('speaks Russian when the language is Russian', async () => {
    setup({}, 'ru');
    renderAt(PATH);
    expect(await panel('Последняя тренировка')).toBeTruthy();
    expect(await panel('Записать тренировку')).toBeTruthy();
    const map = await panel('Карта тела');
    expect(await map.findByRole('button', { name: /Грудь.*2\.5 подх\./ })).toBeInTheDocument();
    expect(await panel('Эта неделя')).toBeTruthy();
    expect(await panel('Мышца')).toBeTruthy();
  });
});

describe('the Gym page: in the personal space', () => {
  it('adds a Gym link beside Money to the personal tabs', async () => {
    setup();
    renderAt('/dashboards/personal');
    const gymLink = await screen.findByRole('link', { name: 'Gym' });
    const moneyLink = screen.getByRole('link', { name: 'Money' });
    expect(gymLink).toHaveAttribute('href', PATH);
    expect(moneyLink).toHaveAttribute('href', '/dashboards/personal/money');
    expect(moneyLink.compareDocumentPosition(gymLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('wears the personal tabs, marks Gym as the page shown and leads back to a tab', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const gymLink = await screen.findByRole('link', { name: 'Gym' });
    expect(gymLink).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Personal' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Today' }));
    await waitFor(() => expect(window.location.pathname).toBe('/dashboards/personal'));
  });
});

describe('the Gym page: the exercise combobox', () => {
  const logPanel = () => panel('Log a workout');
  const many = Array.from({ length: 14 }, (_, i) => exercise(`row-${i}`, `Row variation ${String.fromCharCode(97 + i)}`, 'cable', false, [{ muscle: 'lats', role: 'primary' }]));
  /** The recent workouts are in: the picker's recent exercises come from them. */
  const workoutsIn = async () => (await panel('Last workout')).findByRole('heading', { level: 3, name: 'Chest press machine' });

  it('shows nothing until the field is focused, then the recent exercises first, and at most eight', async () => {
    const user = userEvent.setup();
    setup({ gym: { exercises: [...gym().exercises, ...many] } as Partial<GymData> });
    renderAt(PATH);
    await workoutsIn();
    const log = await logPanel();
    const field = await log.findByRole('combobox', { name: 'Add an exercise' });
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(log.queryByRole('listbox')).toBeNull();
    await user.click(field);
    expect(field).toHaveAttribute('aria-expanded', 'true');
    const options = within(log.getByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(8);
    // Done in the last workouts: the press, crunches and the leg press, then the fly.
    expect(options.slice(0, 4).map((option) => option.textContent)).toEqual(['Chest press machineMachine', 'CrunchesBodyweight', 'Leg pressMachine', 'Pec fly machineMachine']);
    expect(within(log.getByRole('listbox')).getByText('Recent')).toBeInTheDocument();
  });

  it('narrows to what is typed, moves with the arrow keys, chooses with Enter and closes with Escape', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    await workoutsIn();
    const log = await logPanel();
    const field = await log.findByRole('combobox', { name: 'Add an exercise' });
    await user.type(field, 'press');
    const names = () => within(log.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    // A word that starts with it, the recent ones first (the press and the leg press were done lately), then the rest.
    expect(names()).toEqual(['Chest press machineMachine', 'Leg pressMachine', 'Incline dumbbell pressDumbbell', 'Add "press" as a new exercise']);
    expect(field).toHaveAttribute('aria-activedescendant', within(log.getByRole('listbox')).getAllByRole('option')[0].id);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(within(log.getByRole('listbox')).getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(await log.findByRole('group', { name: 'Incline dumbbell press' })).toBeInTheDocument();
    expect(log.queryByRole('listbox')).toBeNull();
    expect(field).toHaveValue('');
    // Enter in the field did not save the workout.
    expect(log.queryByText('Workout saved.')).toBeNull();
    await user.type(field, 'cru');
    expect(log.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(log.queryByRole('listbox')).toBeNull();
    await user.keyboard('{ArrowUp}');
    expect(log.getByRole('listbox')).toBeInTheDocument();
  });

  it('offers to add what was typed as a new exercise, with the name filled in', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.type(await log.findByRole('combobox', { name: 'Add an exercise' }), 'Cable row');
    expect(within(log.getByRole('listbox')).getByText('Nothing found.')).toBeInTheDocument();
    await user.click(within(log.getByRole('listbox')).getByRole('option', { name: 'Add "Cable row" as a new exercise' }));
    const box = within(log.getByRole('group', { name: 'New exercise' }));
    expect(box.getByLabelText('Name')).toHaveValue('Cable row');
  });
});

describe('the Gym page: logging a workout', () => {
  const logPanel = () => panel('Log a workout');

  it('posts the whole workout nested, with exact grams: 17.5 kg is 17500 and 0 kg is sent as 0', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    fireEvent.change(await log.findByLabelText('Date'), { target: { value: '2026-11-23' } });
    const press = await pick(log, user, 'Chest press machine');
    const first = within(press.getByRole('group', { name: 'Set 1' }));
    await user.type(first.getByLabelText('Weight, kg'), '17.5');
    await user.type(first.getByLabelText('Reps'), '10');
    await user.click(first.getByRole('checkbox', { name: 'Warm-up' }));
    await user.click(press.getByRole('button', { name: 'Add a set' }));
    const second = within(press.getByRole('group', { name: 'Set 2' }));
    await user.type(second.getByLabelText('Weight, kg'), '0');
    await user.type(second.getByLabelText('Reps'), '12');
    const crunches = await pick(log, user, 'Crunches');
    await user.type(crunches.getByLabelText('Reps'), '15');
    await user.click(log.getByLabelText('4 of 5'));
    await user.click(log.getByRole('button', { name: 'Save the workout' }));

    await waitFor(() => expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(1));
    expect(api.callsTo('POST', '/gym/workouts')[0].body).toEqual({
      day: '2026-11-23',
      feel: 4,
      entries: [
        {
          exercise_id: 'chest-press-machine',
          sets: [
            { weight_g: 17500, reps: 10, warmup: true },
            { weight_g: 0, reps: 12, warmup: false },
          ],
        },
        { exercise_id: 'crunches', sets: [{ reps: 15, warmup: false }] },
      ],
    });
    expect(await log.findByText('Workout saved.')).toBeInTheDocument();
    // The form is empty again, and the history has the new workout.
    expect(log.queryByRole('group', { name: 'Chest press machine' })).toBeNull();
    expect(await panel('History').then((history) => history.findByRole('button', { name: 'Show the sets of 23 Nov 2026' }))).toBeInTheDocument();
  });

  it('says per hand for a dumbbell and per side for another per-side weight', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const log = await logPanel();
    await pick(log, user, 'Incline dumbbell press');
    expect(log.getByText('Weight is per hand')).toBeInTheDocument();
    await pick(log, user, 'Leg press');
    expect(log.getByText('Weight is per side')).toBeInTheDocument();
    expect(log.getAllByText('Weight is per hand')).toHaveLength(1);
  });

  it('repeats the sets of the last time, without the warm-up, and leaves the button off for an exercise with no history', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    await (await panel('Last workout')).findByRole('heading', { level: 3, name: 'Chest press machine' });
    const log = await logPanel();
    const press = await pick(log, user, 'Chest press machine');
    expect(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Weight, kg')).toHaveValue('');
    await user.click(press.getByRole('button', { name: 'Repeat last time: Chest press machine' }));
    expect(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Weight, kg')).toHaveValue('40');
    expect(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Reps')).toHaveValue('10');
    expect(within(press.getByRole('group', { name: 'Set 2' })).getByLabelText('Weight, kg')).toHaveValue('42.5');
    expect(press.queryByRole('group', { name: 'Set 3' })).toBeNull();
    expect(within(press.getByRole('group', { name: 'Set 1' })).getByRole('checkbox', { name: 'Warm-up' })).not.toBeChecked();
    const dips = await pick(log, user, 'Triceps dips');
    expect(dips.getByRole('button', { name: 'Repeat last time: Triceps dips' })).toBeDisabled();
  });

  it('copies the last set into a new one', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    const press = await pick(log, user, 'Chest press machine');
    const first = within(press.getByRole('group', { name: 'Set 1' }));
    await user.type(first.getByLabelText('Weight, kg'), '1,25');
    await user.type(first.getByLabelText('Reps'), '8');
    await user.click(press.getByRole('button', { name: 'Copy the last set' }));
    expect(within(press.getByRole('group', { name: 'Set 2' })).getByLabelText('Weight, kg')).toHaveValue('1,25');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(1));
    const body = api.callsTo('POST', '/gym/workouts')[0].body as { entries: { sets: unknown[] }[] };
    expect(body.entries[0].sets).toEqual([
      { weight_g: 1250, reps: 8, warmup: false },
      { weight_g: 1250, reps: 8, warmup: false },
    ]);
  });

  it('says what is missing and sends nothing', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.click(await log.findByRole('button', { name: 'Save the workout' }));
    expect(await log.findByRole('alert')).toHaveTextContent('Add at least one exercise.');
    const press = await pick(log, user, 'Chest press machine');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    expect(await log.findByRole('alert')).toHaveTextContent('Every set needs a weight, a level or reps.');
    await user.type(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Weight, kg'), '1.2345');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    expect(await log.findByRole('alert')).toHaveTextContent('A weight is kilograms with up to three decimals');
    expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(0);
  });

  it('shows the server\'s refusal and keeps what was typed', async () => {
    const user = userEvent.setup();
    const api = setup({ fail: ['gym'] });
    renderAt(PATH);
    const log = await logPanel();
    // The catalogue cannot be read: the form is not offered, and there is a retry.
    expect(await log.findByRole('alert')).toHaveTextContent('Could not load the exercises.');
    expect(log.queryByRole('button', { name: 'Save the workout' })).toBeNull();
    api.fail.delete('gym');
    await user.click(log.getByRole('button', { name: 'Try again' }));
    const press = await pick(log, user, 'Chest press machine');
    await user.type(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Reps'), '9');
    api.fail.add('gym');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    expect(await log.findByText('Could not save the workout. Try again.')).toBeInTheDocument();
    expect(within(press.getByRole('group', { name: 'Set 1' })).getByLabelText('Reps')).toHaveValue('9');
  });

  it('adds a new exercise inline with its bar weight, posts it and chooses it', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.click(await log.findByRole('button', { name: 'New exercise' }));
    const box = within(log.getByRole('group', { name: 'New exercise' }));
    await user.type(box.getByLabelText('Name'), 'Cable row');
    await user.type(box.getByLabelText('Bar or lever weight, kg (optional)'), '12.5');
    await user.click(within(box.getByRole('group', { name: 'Primary muscles' })).getByRole('checkbox', { name: 'Lats' }));
    await user.click(within(box.getByRole('group', { name: 'Secondary muscles' })).getByRole('checkbox', { name: 'Biceps' }));
    await user.click(box.getByRole('button', { name: 'Add the exercise' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/exercises')).toHaveLength(1));
    expect(api.callsTo('POST', '/gym/exercises')[0].body).toEqual({
      name: 'Cable row',
      equipment: 'machine',
      per_side: false,
      bar_g: 12500,
      muscles: [
        { muscle: 'lats', role: 'primary' },
        { muscle: 'biceps', role: 'secondary' },
      ],
    });
    expect(await log.findByRole('group', { name: 'Cable row' })).toBeInTheDocument();
    // The catalogue is asked for again, so the picker lists it too.
    await waitFor(() => expect(api.callsTo('GET', '/gym/exercises').length).toBeGreaterThan(1));
  });

  it('refuses a bar heavier than 100 kg before asking the server', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.click(await log.findByRole('button', { name: 'New exercise' }));
    const box = within(log.getByRole('group', { name: 'New exercise' }));
    await user.type(box.getByLabelText('Name'), 'Heavy thing');
    await user.type(box.getByLabelText('Bar or lever weight, kg (optional)'), '101');
    await user.click(box.getByRole('button', { name: 'Add the exercise' }));
    expect(await box.findByRole('alert')).toHaveTextContent('The bar weight is kilograms up to 100');
    expect(api.callsTo('POST', '/gym/exercises')).toHaveLength(0);
  });

  it('says when an exercise with that name exists', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.click(await log.findByRole('button', { name: 'New exercise' }));
    const box = within(log.getByRole('group', { name: 'New exercise' }));
    await user.type(box.getByLabelText('Name'), 'Crunches');
    await user.click(box.getByRole('button', { name: 'Add the exercise' }));
    expect(await box.findByRole('alert')).toHaveTextContent('An exercise with this name already exists.');
  });
});

describe('the Gym page: editing and deleting', () => {
  it('loads a workout into the form and saves it whole with a PUT', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const last = await panel('Last workout');
    await user.click(await last.findByRole('button', { name: 'Edit this workout' }));
    const log = await panel('Edit the workout');
    const press = within(await log.findByRole('group', { name: 'Chest press machine' }));
    const third = within(press.getByRole('group', { name: 'Set 3' }));
    expect(third.getByLabelText('Weight, kg')).toHaveValue('42.5');
    await user.clear(third.getByLabelText('Weight, kg'));
    await user.type(third.getByLabelText('Weight, kg'), '45');
    await user.click(log.getByRole('button', { name: 'Save the changes' }));

    await waitFor(() => expect(api.callsTo('PUT', '/gym/workouts/w-2')).toHaveLength(1));
    expect(api.callsTo('PUT', '/gym/workouts/w-2')[0].body).toEqual({
      day: '2026-11-20',
      title: 'Push day',
      feel: 4,
      entries: [
        {
          exercise_id: 'chest-press-machine',
          setup: 'Seat 4',
          sets: [
            { weight_g: 20000, reps: 12, warmup: true },
            { weight_g: 40000, reps: 10, warmup: false },
            { weight_g: 45000, reps: 8, warmup: false },
          ],
        },
        { exercise_id: 'crunches', sets: [{ reps: 20, warmup: false }] },
        { exercise_id: 'leg-press', sets: [{ weight_g: 60000, reps: 10, warmup: false }] },
      ],
    });
    expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(0);
    // Back to a new workout once it is saved.
    expect(await panel('Log a workout')).toBeTruthy();
  });

  it('edits from a row of the history too, and the edit can be cancelled', async () => {
    const user = userEvent.setup();
    setup();
    renderAt(PATH);
    const history = await panel('History');
    const row = (await history.findByRole('button', { name: 'Show the sets of 13 Nov 2026' })).closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const log = await panel('Edit the workout');
    expect(await log.findByRole('group', { name: 'Pec fly machine' })).toBeInTheDocument();
    await user.click(log.getByRole('button', { name: 'Cancel editing' }));
    expect(await panel('Log a workout')).toBeTruthy();
  });

  it('deletes only after a second click on the same button', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const history = await panel('History');
    const row = (await history.findByRole('button', { name: 'Show the sets of 20 Nov 2026' })).closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(api.callsTo('DELETE', '/gym/workouts')).toHaveLength(0);
    await user.click(within(row).getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => expect(api.callsTo('DELETE', '/gym/workouts/w-2')).toHaveLength(1));
    await waitFor(() => expect(history.queryByRole('button', { name: 'Show the sets of 20 Nov 2026' })).toBeNull());
    expect(history.getByRole('button', { name: 'Show the sets of 13 Nov 2026' })).toBeInTheDocument();
  });
});

describe('the Gym page: kinds of session, the plan and the profile', () => {
  const profile = { height_mm: 1800, goal: 'stay strong', plan_strength: 3, plan_stretch: 2, plan_cardio: 0, limitations: 'invented: go easy on the left knee' };

  it('logs a cardio session with no exercise: its kind and minutes, an empty list', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    fireEvent.change(await log.findByLabelText('Date'), { target: { value: '2026-11-23' } });
    await user.click(log.getByLabelText('Cardio'));
    await user.type(log.getByLabelText('Minutes (optional)'), '35');
    await user.type(log.getByLabelText('Note (optional)'), 'easy bike');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(1));
    expect(api.callsTo('POST', '/gym/workouts')[0].body).toEqual({ day: '2026-11-23', note: 'easy bike', kind: 'cardio', duration_min: 35, entries: [] });
    expect(await log.findByText('Workout saved.')).toBeInTheDocument();
    // The newest workout is the session now: its kind and minutes, its note instead of exercises.
    const last = await panel('Last workout');
    expect(await last.findByText('Cardio')).toBeInTheDocument();
    expect(last.getByText('35 min')).toBeInTheDocument();
    expect(last.getByText('easy bike')).toBeInTheDocument();
  });

  it('still wants an exercise for a strength workout, and a sensible number of minutes otherwise', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    await user.click(await log.findByRole('button', { name: 'Save the workout' }));
    expect(await log.findByRole('alert')).toHaveTextContent('Add at least one exercise.');
    await user.click(log.getByLabelText('Stretching'));
    await user.type(log.getByLabelText('Minutes (optional)'), '5000');
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    expect(await log.findByRole('alert')).toHaveTextContent('Minutes are a whole number from 1 to 1440.');
    expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(0);
  });

  it('offers no exercise rows for a stretch or cardio session, and sends none', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    await pick(log, user, 'Chest press machine');
    expect(log.getByRole('group', { name: 'Chest press machine' })).toBeInTheDocument();
    await user.click(log.getByLabelText('Stretching'));
    expect(log.queryByRole('combobox', { name: 'Add an exercise' })).toBeNull();
    expect(log.queryByRole('group', { name: 'Chest press machine' })).toBeNull();
    fireEvent.change(log.getByLabelText('Date'), { target: { value: '2026-11-23' } });
    await user.click(log.getByRole('button', { name: 'Save the workout' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/workouts')).toHaveLength(1));
    expect(api.callsTo('POST', '/gym/workouts')[0].body).toEqual({ day: '2026-11-23', kind: 'stretch', entries: [] });
    // Back on strength the exercises are offered again.
    await user.click(log.getByLabelText('Strength'));
    expect(log.getByRole('combobox', { name: 'Add an exercise' })).toBeInTheDocument();
  });

  it('shows the kind of a session as a pill in the last workout and the history', async () => {
    setup({ gym: { workouts: [workout('w-9', '2026-11-22', null, null, []), structuredClone(W0)].map((one, i) => (i === 0 ? { ...one, kind: 'stretch', duration_min: 20 } : one)) } as Partial<GymData> });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByText('Stretching')).toBeInTheDocument();
    expect(last.getByText('20 min')).toBeInTheDocument();
    const history = await panel('History');
    expect(await history.findAllByText('Stretching')).toHaveLength(1);
    expect(history.getByText(/· 20 min/)).toBeInTheDocument();
  });

  it('edits an existing exercise: per hand or side, the bar and the muscles, with a PATCH of only what the form holds', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    const incline = await pick(log, user, 'Incline dumbbell press');
    expect(log.getByText('Weight is per hand')).toBeInTheDocument();
    await user.click(incline.getByRole('button', { name: 'Edit exercise: Incline dumbbell press' }));
    const box = within(log.getByRole('group', { name: 'Edit the exercise' }));
    expect(box.getByLabelText('Name')).toHaveValue('Incline dumbbell press');
    expect(box.getByRole('checkbox', { name: 'Weight is per hand or side' })).toBeChecked();
    expect(box.getByLabelText('Bar or lever weight, kg (optional)')).toHaveValue('');
    expect(within(box.getByRole('group', { name: 'Primary muscles' })).getByRole('checkbox', { name: 'Chest' })).toBeChecked();
    await user.click(box.getByRole('checkbox', { name: 'Weight is per hand or side' }));
    await user.type(box.getByLabelText('Bar or lever weight, kg (optional)'), '20');
    await user.click(within(box.getByRole('group', { name: 'Secondary muscles' })).getByRole('checkbox', { name: 'Triceps' }));
    await user.click(box.getByRole('button', { name: 'Save the exercise' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/gym/exercises/incline-dumbbell-press')).toHaveLength(1));
    expect(api.callsTo('PATCH', '/gym/exercises/incline-dumbbell-press')[0].body).toEqual({
      name: 'Incline dumbbell press',
      equipment: 'dumbbell',
      per_side: false,
      bar_g: 20000,
      archived: false,
      muscles: [
        { muscle: 'chest', role: 'primary' },
        { muscle: 'triceps', role: 'secondary' },
      ],
    });
    // The catalogue is read again: the hint follows the change and the form closes.
    await waitFor(() => expect(log.queryByText('Weight is per hand')).toBeNull());
    expect(log.queryByRole('group', { name: 'Edit the exercise' })).toBeNull();
  });

  it('archives an exercise from its form, and the form of a new one has no such box', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    await user.click(await log.findByRole('button', { name: 'New exercise' }));
    expect(log.queryByRole('checkbox', { name: /^Archived/ })).toBeNull();
    await user.click(log.getByRole('button', { name: 'Close' }));
    const crunches = await pick(log, user, 'Crunches');
    await user.click(crunches.getByRole('button', { name: 'Edit exercise: Crunches' }));
    const box = within(log.getByRole('group', { name: 'Edit the exercise' }));
    expect(box.getByRole('checkbox', { name: /^Archived/ })).not.toBeChecked();
    await user.click(box.getByRole('checkbox', { name: /^Archived/ }));
    await user.click(box.getByRole('button', { name: 'Save the exercise' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/gym/exercises/crunches')).toHaveLength(1));
    expect(api.callsTo('PATCH', '/gym/exercises/crunches')[0].body).toMatchObject({ archived: true, bar_g: null });
    // An archived exercise stays in the picker, listed last and tagged.
    await user.type(log.getByRole('combobox', { name: 'Add an exercise' }), 'crunch');
    expect(within(log.getByRole('listbox')).getByRole('option', { name: /Crunches.*archived/ })).toBeInTheDocument();
  });

  it('clears a bar weight with a null', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { exercises: [{ ...exercise('smith', 'Smith press', 'machine', false, [{ muscle: 'chest', role: 'primary' }]), bar_g: 15000 }, ...gym().exercises] } as Partial<GymData> });
    renderAt(PATH);
    const log = await panel('Log a workout');
    const smith = await pick(log, user, 'Smith press');
    await user.click(smith.getByRole('button', { name: 'Edit exercise: Smith press' }));
    const box = within(log.getByRole('group', { name: 'Edit the exercise' }));
    expect(box.getByLabelText('Bar or lever weight, kg (optional)')).toHaveValue('15');
    await user.clear(box.getByLabelText('Bar or lever weight, kg (optional)'));
    await user.click(box.getByRole('button', { name: 'Save the exercise' }));
    await waitFor(() => expect(api.callsTo('PATCH', '/gym/exercises/smith')).toHaveLength(1));
    expect(api.callsTo('PATCH', '/gym/exercises/smith')[0].body).toMatchObject({ bar_g: null });
  });

  it('shows the week against the plan per kind', async () => {
    setup({ gym: { summary: { ...gym().summary, done: { strength: 1, stretch: 2, cardio: 1 }, plan: { strength: 3, stretch: 2, cardio: 0 } } } as Partial<GymData> });
    renderAt(PATH);
    const week = await panel('This week');
    expect(await week.findByText('Strength: 1 of 3')).toBeInTheDocument();
    expect(week.getByText('Stretching: 2 of 2')).toBeInTheDocument();
    // No plan for a kind: just what was done.
    expect(week.getByText('Cardio: 1')).toBeInTheDocument();
  });

  it('shows the limitations as a quiet line by the logger, and nothing when there are none', async () => {
    setup({ gym: { profile } as Partial<GymData> });
    renderAt(PATH);
    const log = await panel('Log a workout');
    expect(await log.findByText('Keep in mind: invented: go easy on the left knee')).toBeInTheDocument();
  });

  it('has no such line without limitations', async () => {
    setup();
    renderAt(PATH);
    const log = await panel('Log a workout');
    await log.findByRole('button', { name: 'Save the workout' });
    expect(log.queryByText(/Keep in mind/)).toBeNull();
  });

  it('fills the profile form from the server and saves the whole profile, height as exact millimetres', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { profile } as Partial<GymData> });
    renderAt(PATH);
    const about = await panel('About you');
    expect(await about.findByLabelText('Height, cm')).toHaveValue('180');
    expect(about.getByLabelText('Goal (short)')).toHaveValue('stay strong');
    expect(about.getByLabelText('Strength')).toHaveValue('3');
    await user.clear(about.getByLabelText('Height, cm'));
    await user.type(about.getByLabelText('Height, cm'), '175,5');
    await user.clear(about.getByLabelText('Cardio'));
    await user.type(about.getByLabelText('Cardio'), '1');
    await user.clear(about.getByLabelText('Limitations'));
    await user.click(about.getByRole('button', { name: 'Save the profile' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/profile')).toHaveLength(1));
    expect(api.callsTo('PUT', '/gym/profile')[0].body).toEqual({ height_mm: 1755, goal: 'stay strong', plan_strength: 3, plan_stretch: 2, plan_cardio: 1, limitations: null });
    expect(await about.findByText('Profile saved.')).toBeInTheDocument();
    // The summary is asked for again (the plan is in it), and the reminder by the logger is gone.
    await waitFor(() => expect(api.callsTo('GET', '/gym/summary').length).toBeGreaterThan(1));
    await waitFor(() => expect(screen.queryByText(/Keep in mind/)).toBeNull());
  });

  it('refuses a height or a plan that makes no sense before asking the server', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const about = await panel('About you');
    await user.type(await about.findByLabelText('Height, cm'), '12');
    await user.click(about.getByRole('button', { name: 'Save the profile' }));
    expect(await about.findByRole('alert')).toHaveTextContent('Height in centimetres, 50 to 250.');
    await user.clear(about.getByLabelText('Height, cm'));
    await user.clear(about.getByLabelText('Strength'));
    await user.type(about.getByLabelText('Strength'), '15');
    await user.click(about.getByRole('button', { name: 'Save the profile' }));
    expect(await about.findByRole('alert')).toHaveTextContent('Sessions a week: a whole number from 0 to 14.');
    expect(api.callsTo('PUT', '/gym/profile')).toHaveLength(0);
  });
});

describe('the Gym page: without live data and for assistive technology', () => {
  it('says it needs the live data and asks the gym API for nothing', async () => {
    const api = setup({ enabled: false });
    renderAt(PATH);
    expect(await screen.findByText('The gym needs the live data.')).toBeInTheDocument();
    expect(api.calls.filter((call) => call.path.startsWith('/gym'))).toHaveLength(0);
  });

  it('has its panels in order, each named by its heading, and every control named', async () => {
    setup();
    renderAt(PATH);
    await panel('History');
    const headings = within(main()).getAllByRole('heading', { level: 2 });
    const names = ['Body map', 'Muscle', 'This week', 'Body composition', 'Body measurements', 'Last workout', 'Log a workout', 'Progress', 'History', 'Head picture', 'About you'];
    expect(headings.map((heading) => heading.textContent)).toEqual(names);
    for (const name of names) {
      expect(within(main()).getByRole('region', { name })).toBeInTheDocument();
    }
    await within(main()).findByRole('combobox', { name: 'Exercise' });
    for (const button of within(main()).getAllByRole('button')) expect(button).toHaveAccessibleName();
    for (const chart of within(main()).getAllByRole('img')) expect(chart).toHaveAccessibleName();
    // The figure is a picture of the list beside it: it is hidden, and nothing inside it takes focus.
    const figures = Array.from(main().querySelectorAll('svg[aria-hidden="true"]'));
    expect(figures.length).toBeGreaterThanOrEqual(2);
    expect(figures.every((figure) => figure.querySelector('[tabindex]') === null)).toBe(true);
  });
});

const FRONT_PHOTO = { slot: 'front', content_type: 'image/jpeg', offset_x: 0, offset_y: 0, scale: 1500, width: 576, height: 768, cutout: false, updated_at: '2026-11-20T09:00:00Z' };
const BACK_CUTOUT = { slot: 'back', content_type: 'image/webp', offset_x: 0, offset_y: 0, scale: 1300, width: 1086, height: 1448, cutout: true, updated_at: '2026-11-22T09:00:00Z' };

describe('the Gym page: the head photo', () => {
  it('keeps the drawn head without a photo, and says so in its panel', async () => {
    setup();
    const { container } = renderAt(PATH);
    const photo = await panel('Head picture');
    expect(await photo.findByText('No picture yet: the figure shows a plain head.')).toBeInTheDocument();
    expect(photo.getByRole('button', { name: 'Choose a picture' })).toBeInTheDocument();
    expect(container.querySelector('[data-layer="photo"]')).toBeNull();
  }, 20000);

  it('draws a saved photo in the front head only, above the head and the neck muscles, clipped and out of the pointer\'s way', async () => {
    setup({ gym: { photos: [FRONT_PHOTO] } as Partial<GymData> });
    const { container } = renderAt(PATH);
    await (await panel('Head picture')).findByRole('group', { name: 'Place the picture in the head' });
    const layers = Array.from(container.querySelectorAll('div[data-view] [data-layer="photo"]'));
    expect(layers).toHaveLength(1);
    expect(container.querySelector('div[data-view="front"] [data-layer="photo"]')).toBe(layers[0]);
    expect(container.querySelector('div[data-view="back"] [data-layer="photo"]')).toBeNull();
    const image = layers[0].querySelector('image') as SVGImageElement;
    expect(image.getAttribute('href')).toBe('/api/dashboards/v1/gym/profile/photo/front?v=2026-11-20T09%3A00%3A00Z');
    expect(image.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    expect(layers[0].getAttribute('pointer-events')).toBe('none');
    const clip = layers[0].querySelector('clipPath') as Element;
    expect(clip.querySelectorAll('path')).toHaveLength(2);
    expect((image.parentElement as Element).getAttribute('clip-path')).toBe(`url(#${clip.id})`);
    // Painted after the head (the cover layer) and so after every neck muscle.
    const cover = container.querySelector('div[data-view="front"] [data-layer="cover"]') as Element;
    const neck = Array.from(container.querySelectorAll('div[data-view="front"] [data-muscle="neck"]'));
    expect(cover.compareDocumentPosition(layers[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const muscle of neck) expect(muscle.compareDocumentPosition(layers[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }, 20000);

  it('uploads a chosen picture with the placement the owner set, then shows it in the figure', async () => {
    const user = userEvent.setup();
    const api = setup();
    const { container } = renderAt(PATH);
    const photo = await panel('Head picture');
    await user.upload(await photo.findByLabelText('Choose a picture'), new File(['x'], 'invented.jpg', { type: 'image/jpeg' }));
    const stage = await photo.findByRole('group', { name: 'Place the picture in the head' });
    // A zoom to 2.0x (a photo at 1.0x has no room to move), then a keyboard move: right twice (50) and down once (25).
    fireEvent.change(photo.getByLabelText('Zoom'), { target: { value: '2000' } });
    stage.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    expect(photo.queryByRole('button', { name: 'Save the picture' })).not.toBeNull();
    await user.click(photo.getByRole('button', { name: 'Save the picture' }));
    expect(await photo.findByText('Picture saved.')).toBeInTheDocument();
    const puts = api.callsTo('PUT', '/gym/profile/photo/front');
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toContain('offset_x=50&offset_y=25&scale=2000');
    expect(container.querySelector('div[data-view="front"] [data-layer="photo"] image')).not.toBeNull();
    expect(photo.getByRole('button', { name: 'Replace the picture' })).toBeInTheDocument();
  }, 20000);

  it('keeps the saved picture and only moves it, and removes it on request', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { photos: [FRONT_PHOTO] } as Partial<GymData> });
    const { container } = renderAt(PATH);
    const photo = await panel('Head picture');
    const stage = await photo.findByRole('group', { name: 'Place the picture in the head' });
    stage.focus();
    await user.keyboard('{ArrowLeft}');
    await user.click(photo.getByRole('button', { name: 'Save the picture' }));
    expect(await photo.findByText('Picture saved.')).toBeInTheDocument();
    const puts = api.callsTo('PUT', '/gym/profile/photo/front');
    expect(puts[0].url).toContain('offset_x=-25&offset_y=0&scale=1500');
    expect(puts[0].headers['Content-Type']).toBe('application/octet-stream');

    await user.click(photo.getByRole('button', { name: 'Remove the picture' }));
    expect(await photo.findByText('Picture removed.')).toBeInTheDocument();
    expect(api.callsTo('DELETE', '/gym/profile/photo/front')).toHaveLength(1);
    expect(container.querySelector('[data-layer="photo"]')).toBeNull();
    expect(photo.getByText('No picture yet: the figure shows a plain head.')).toBeInTheDocument();
  }, 20000);

  it('refuses a file that is not a JPEG, PNG or WebP without sending anything', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const api = setup();
    renderAt(PATH);
    const photo = await panel('Head picture');
    await user.upload(await photo.findByLabelText('Choose a picture'), new File(['x'], 'invented.txt', { type: 'text/plain' }));
    expect(await photo.findByRole('alert')).toHaveTextContent('Choose a JPEG, PNG or WebP picture.');
    expect(api.callsTo('PUT', '/gym/profile/photo/front')).toHaveLength(0);
    expect(photo.queryByRole('group', { name: 'Place the picture in the head' })).toBeNull();
  }, 20000);
});

describe('the Gym page: a cut-out head and the back of the head', () => {
  it('draws a saved cut-out in the back figure, unclipped and above the muscles, and leaves the front head drawn', async () => {
    setup({ gym: { photos: [BACK_CUTOUT] } as Partial<GymData> });
    const { container } = renderAt(PATH);
    await (await panel('Head picture')).findByRole('button', { name: 'Back of the head' });
    const layer = container.querySelector('div[data-view="back"] [data-layer="photo"]') as Element;
    expect(layer.getAttribute('data-cutout')).toBe('true');
    expect(layer.querySelector('clipPath')).toBeNull();
    const image = layer.querySelector('image') as SVGImageElement;
    expect(image.getAttribute('href')).toBe('/api/dashboards/v1/gym/profile/photo/back?v=2026-11-22T09%3A00%3A00Z');
    expect(image.getAttribute('preserveAspectRatio')).toBe('none');
    // The drawn head of the back figure is not painted; the front figure keeps its own and has no picture.
    expect(container.querySelector('div[data-view="back"] [data-layer="cover"]')).toBeNull();
    expect(container.querySelector('div[data-view="front"] [data-layer="cover"]')).not.toBeNull();
    expect(container.querySelector('div[data-view="front"] [data-layer="photo"]')).toBeNull();
    // Taller than the head oval (1.3x) and as wide as its own aspect says: wider than tall is never the case for this picture.
    expect(Number(image.getAttribute('height'))).toBeGreaterThan(Number(image.getAttribute('width')));
    const neck = Array.from(container.querySelectorAll('div[data-view="back"] [data-muscle="neck"]'));
    expect(neck.length).toBeGreaterThan(0);
    for (const muscle of neck) expect(muscle.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }, 20000);

  it('saves a chosen picture with transparency as a cut-out for the back of the head, first 1.3x the head', async () => {
    const user = userEvent.setup();
    vi.mocked(prepareImage).mockResolvedValueOnce({ blob: new Blob(['x'], { type: 'image/webp' }), dataUrl: 'data:image/webp;base64,eA==', hasAlpha: true, width: 543, height: 724 });
    const api = setup();
    const { container } = renderAt(PATH);
    const photo = await panel('Head picture');
    await user.click(await photo.findByRole('button', { name: 'Back of the head' }));
    expect(photo.getByRole('button', { name: 'Back of the head' })).toHaveAttribute('aria-pressed', 'true');
    await user.upload(photo.getByLabelText('Choose a picture'), new File(['x'], 'invented.png', { type: 'image/png' }));
    await photo.findByRole('group', { name: 'Place the picture in the head' });
    expect(photo.getByLabelText('Zoom')).toHaveValue('1300');
    expect(photo.getByText(/replaces the drawn head/)).toBeInTheDocument();
    await user.click(photo.getByRole('button', { name: 'Save the picture' }));
    expect(await photo.findByText('Picture saved.')).toBeInTheDocument();
    expect(api.callsTo('PUT', '/gym/profile/photo/front')).toHaveLength(0);
    const puts = api.callsTo('PUT', '/gym/profile/photo/back');
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toContain('offset_x=0&offset_y=0&scale=1300&width=543&height=724&cutout=true');
    expect(container.querySelector('div[data-view="back"] [data-layer="photo"][data-cutout="true"]')).not.toBeNull();
  }, 20000);

  it('keeps a saved cut-out a cut-out when only its placement moves', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { photos: [BACK_CUTOUT] } as Partial<GymData> });
    renderAt(PATH);
    const photo = await panel('Head picture');
    await user.click(await photo.findByRole('button', { name: 'Back of the head' }));
    const stage = await photo.findByRole('group', { name: 'Place the picture in the head' });
    stage.focus();
    await user.keyboard('{ArrowDown}');
    await user.click(photo.getByRole('button', { name: 'Save the picture' }));
    expect(await photo.findByText('Picture saved.')).toBeInTheDocument();
    const puts = api.callsTo('PUT', '/gym/profile/photo/back');
    // A cut-out may move even at its first scale (a photo could not), and only the placement is sent.
    expect(puts[0].url).toContain('offset_x=0&offset_y=25&scale=1300');
    expect(puts[0].url).not.toContain('cutout');
    expect(api.gym.photos?.[0]).toMatchObject({ slot: 'back', cutout: true, width: 1086, height: 1448 });
  }, 20000);
});

describe('the Gym page: the side of the head, for the 3D view only', () => {
  it('offers the side as a third head, says it is for 3D only, saves it under its own slot and draws nothing on the 2D figure', async () => {
    const user = userEvent.setup();
    vi.mocked(prepareImage).mockResolvedValueOnce({ blob: new Blob(['x'], { type: 'image/webp' }), dataUrl: 'data:image/webp;base64,eA==', hasAlpha: true, width: 543, height: 724 });
    const api = setup();
    const { container } = renderAt(PATH);
    const photo = await panel('Head picture');
    await user.click(await photo.findByRole('button', { name: 'Side of the head' }));
    expect(photo.getByRole('button', { name: 'Side of the head' })).toHaveAttribute('aria-pressed', 'true');
    expect(photo.getByText(/Only the 3D view uses it/)).toBeInTheDocument();
    await user.upload(photo.getByLabelText('Choose a picture'), new File(['x'], 'invented.png', { type: 'image/png' }));
    await photo.findByRole('group', { name: 'Place the picture in the head' });
    await user.click(photo.getByRole('button', { name: 'Save the picture' }));
    expect(await photo.findByText('Picture saved.')).toBeInTheDocument();
    expect(api.callsTo('PUT', '/gym/profile/photo/front')).toHaveLength(0);
    const puts = api.callsTo('PUT', '/gym/profile/photo/side');
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toContain('width=543&height=724&cutout=true');
    // The 2D figures ignore it: no picture layer in either.
    expect(container.querySelector('div[data-view="front"] [data-layer="photo"]')).toBeNull();
    expect(container.querySelector('div[data-view="back"] [data-layer="photo"]')).toBeNull();
  }, 20000);

  it('says it in Russian too', async () => {
    const user = userEvent.setup();
    setup({}, 'ru');
    renderAt(PATH);
    const photo = await panel('Картинка головы');
    await user.click(await photo.findByRole('button', { name: 'Голова сбоку' }));
    expect(photo.getByText(/Её использует только 3D-вид/)).toBeInTheDocument();
  }, 20000);
});

const measurement = (day: string, extra: Record<string, unknown>) => ({ day, time: '08:00', source: 'manual', updated_at: `${day}T08:00:00Z`, ...extra });

const LATEST = measurement('2026-11-20', {
  time: '07:45',
  weight_g: 81200,
  fat_pm: 224,
  skeletal_muscle_g: 36100,
  visceral_fat: 8,
  bmr_kcal: 1790,
  smi_x100: 760,
  left_arm_fat_g: 1500,
  left_arm_muscle_g: 5200,
  trunk_fat_g: 8100,
  trunk_muscle_g: 28400,
});
const EARLIER = measurement('2026-11-10', { weight_g: 80400, fat_pm: 230, skeletal_muscle_g: 36500, visceral_fat: 8 });

describe('the Gym page: body composition', () => {
  it('says so when there is no measurement, and offers the first', async () => {
    setup();
    renderAt(PATH);
    const block = await panel('Body composition');
    expect(await block.findByText('No measurements yet. Add one from a smart-scale report.')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Add the first measurement' })).toBeInTheDocument();
    expect(block.queryByRole('img')).toBeNull();
  });

  it('shows the latest measurement, the change against the one before, two lines and the segments, as numbers only', async () => {
    setup({ gym: { compositions: [LATEST, EARLIER] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    expect(await block.findByText('Measured on 20 Nov at 07:45')).toBeInTheDocument();
    expect(block.getByText('+0.8 kg since 10 Nov')).toBeInTheDocument();
    expect(block.getByText('-0.6% since 10 Nov')).toBeInTheDocument();
    expect(block.getByText('-0.4 kg since 10 Nov')).toBeInTheDocument();
    // The figures the report had are in the grid; the ones it did not have are not.
    expect(block.getByText('Visceral fat')).toBeInTheDocument();
    expect(block.getByText('1790 kcal')).toBeInTheDocument();
    expect(block.getByText('7.60')).toBeInTheDocument();
    expect(block.queryByText('Bone mass')).toBeNull();
    const segments = within(block.getByRole('table', { name: 'By segment' }));
    expect(segments.getByRole('row', { name: /Left arm 1\.5 5\.2/ })).toBeInTheDocument();
    expect(segments.getByRole('row', { name: /Trunk 8\.1 28\.4/ })).toBeInTheDocument();
    const charts = block.getAllByRole('img');
    expect(charts.map((chart) => chart.getAttribute('aria-label'))).toEqual([
      'Body fat, %: 2 measurements, from 10 Nov to 20 Nov, first 23.0, last 22.4',
      'Skeletal muscle mass, kg: 2 measurements, from 10 Nov to 20 Nov, first 36.5, last 36.1',
    ]);
    // No verdicts or advice, only numbers.
    expect(block.queryByText(/healthy|normal|optimal|good|bad|should/i)).toBeNull();
  });

  it('draws no line from a single measurement', async () => {
    setup({ gym: { compositions: [LATEST] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    expect(await block.findByText('Measured on 20 Nov at 07:45')).toBeInTheDocument();
    expect(block.queryByRole('img')).toBeNull();
    expect(block.queryByText(/since/)).toBeNull();
  });

  it('saves a new measurement as exact integers, and the body weight follows', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Add the first measurement' }));
    await user.type(block.getByLabelText('Weight, kg'), '81,2');
    await user.type(block.getByLabelText('Body fat, %'), '22.4');
    await user.type(block.getByLabelText('Visceral fat'), '8');
    await user.type(block.getByLabelText('Left arm fat'), '1.5');
    await user.click(block.getByRole('button', { name: 'Save the measurement' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/body-composition/')).toHaveLength(1));
    const put = api.callsTo('PUT', '/gym/body-composition/')[0];
    expect(put.path).toMatch(/\/gym\/body-composition\/\d{4}-\d{2}-\d{2}\/\d{2}%3A\d{2}$/);
    expect(put.body).toEqual({ source: 'manual', weight_g: 81200, fat_pm: 224, visceral_fat: 8, left_arm_fat_g: 1500 });
    // The measurement is shown, and the body-weight log and the summary were asked for again.
    expect((await block.findAllByText('81.2 kg')).length).toBeGreaterThan(0);
    await waitFor(() => expect(api.callsTo('GET', '/gym/body-weight').length).toBeGreaterThan(1));
    expect(block.queryByRole('form')).toBeNull();
  });

  it('names the figures that are not numbers and sends nothing', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Add the first measurement' }));
    await user.type(block.getByLabelText('Weight, kg'), 'heavy');
    await user.type(block.getByLabelText('Body fat, %'), '101');
    await user.click(block.getByRole('button', { name: 'Save the measurement' }));
    expect(await block.findByRole('alert')).toHaveTextContent('Check these figures: Weight, Body fat.');
    expect(api.callsTo('PUT', '/gym/body-composition/')).toHaveLength(0);
  });

  it('edits a measurement from the list, saving it back to its own day whole', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { compositions: [LATEST, EARLIER] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Edit 2026-11-10 08:00' }));
    const weight = block.getByLabelText('Weight, kg');
    expect(weight).toHaveValue('80.4');
    expect(block.getByLabelText('Time')).toHaveValue('08:00');
    await user.clear(weight);
    await user.type(weight, '80.6');
    await user.click(block.getByRole('button', { name: 'Save the measurement' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/body-composition/2026-11-10/08%3A00')).toHaveLength(1));
    expect(api.callsTo('PUT', '/gym/body-composition/2026-11-10/08%3A00')[0].body).toEqual({ source: 'manual', weight_g: 80600, fat_pm: 230, skeletal_muscle_g: 36500, visceral_fat: 8 });
    expect(api.callsTo('DELETE', '/gym/body-composition/')).toHaveLength(0);
  });

  it('moving a measurement to another minute saves the new one and removes the old one', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { compositions: [LATEST, EARLIER] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Edit 2026-11-10 08:00' }));
    fireEvent.change(block.getByLabelText('Time'), { target: { value: '09:15' } });
    await user.click(block.getByRole('button', { name: 'Save the measurement' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/body-composition/2026-11-10/09%3A15')).toHaveLength(1));
    await waitFor(() => expect(api.callsTo('DELETE', '/gym/body-composition/2026-11-10/08%3A00')).toHaveLength(1));
  });

  it('shows the latest measurement of the day, keeps the others in the list and compares with the day before', async () => {
    const user = userEvent.setup();
    const evening = measurement('2026-11-20', { time: '21:30', source: 'import', weight_g: 81000, fat_pm: 221 });
    setup({ gym: { compositions: [evening, LATEST, EARLIER] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    expect(await block.findByText('Measured on 20 Nov at 21:30')).toBeInTheDocument();
    expect(block.getByText('1 more the same day, in the list below')).toBeInTheDocument();
    expect(block.getByText('+0.6 kg since 10 Nov')).toBeInTheDocument();
    expect(block.getByText('-0.9% since 10 Nov')).toBeInTheDocument();
    // One point per day in the lines, and every measurement in the list with its time and source.
    expect(block.getAllByRole('img').map((chart) => chart.getAttribute('aria-label'))[0]).toContain('2 measurements');
    await user.click(block.getByText('All measurements'));
    expect(block.getByRole('button', { name: 'Edit 2026-11-20 21:30' })).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Edit 2026-11-20 07:45' })).toBeInTheDocument();
    expect(block.getByText('Import')).toBeInTheDocument();
  });

  it('says a day that has a measurement is replaced whole', async () => {
    const user = userEvent.setup();
    setup({ gym: { compositions: [LATEST] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Add a measurement' }));
    expect(block.queryByText('A measurement at this day and time exists: saving replaces it whole.')).toBeNull();
    fireEvent.change(block.getByLabelText('Day'), { target: { value: '2026-11-20' } });
    fireEvent.change(block.getByLabelText('Time'), { target: { value: '07:45' } });
    expect(block.getByText('A measurement at this day and time exists: saving replaces it whole.')).toBeInTheDocument();
    fireEvent.change(block.getByLabelText('Time'), { target: { value: '07:46' } });
    expect(block.queryByText('A measurement at this day and time exists: saving replaces it whole.')).toBeNull();
  });

  it('deletes only after a second click on the same button', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { compositions: [LATEST, EARLIER] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body composition');
    await user.click(await block.findByRole('button', { name: 'Delete 2026-11-10 08:00' }));
    expect(api.callsTo('DELETE', '/gym/body-composition/')).toHaveLength(0);
    await user.click(block.getByRole('button', { name: 'Delete for sure 2026-11-10 08:00' }));
    await waitFor(() => expect(api.callsTo('DELETE', '/gym/body-composition/2026-11-10/08%3A00')).toHaveLength(1));
    await waitFor(() => expect(block.queryByRole('button', { name: 'Edit 2026-11-10 08:00' })).toBeNull());
  });

  it('speaks Russian when the language is Russian', async () => {
    setup({ gym: { compositions: [LATEST] } as Partial<GymData> }, 'ru');
    renderAt(PATH);
    const block = await panel('Состав тела');
    expect(await block.findByText(/^Замер .+ в 07:45$/)).toBeInTheDocument();
    expect(block.getByText('1790 ккал')).toBeInTheDocument();
  });
});

const tape = (day: string, extra: Record<string, unknown>) => ({ day, updated_at: `${day}T08:00:00Z`, ...extra });
const TAPE_NOW = tape('2026-11-18', { neck_mm: 385, chest_mm: 1010, waist_mm: 840 });
const TAPE_BEFORE = tape('2026-11-08', { neck_mm: 385, chest_mm: 1005, waist_mm: 852 });

describe('the Gym page: body measurements', () => {
  it('says so when there is none, and offers the first', async () => {
    setup();
    renderAt(PATH);
    const block = await panel('Body measurements');
    expect(await block.findByText('No tape measurements yet. Add the first one.')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Add the first sizes' })).toBeInTheDocument();
  });

  it('shows the latest sizes in centimetres with the change since the one before, and a line for the picked size', async () => {
    const user = userEvent.setup();
    setup({ gym: { measurements: [TAPE_NOW, TAPE_BEFORE] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body measurements');
    expect(await block.findByText('Measured on 18 Nov')).toBeInTheDocument();
    expect(block.getByText('84 cm')).toBeInTheDocument();
    expect(block.getByText('(-1.2 cm since 8 Nov)')).toBeInTheDocument();
    expect(block.getByText('(+0.5 cm since 8 Nov)')).toBeInTheDocument();
    // An unchanged size shows no change, a size the day did not have is not listed.
    expect(block.getAllByText(/since/)).toHaveLength(2);
    expect(block.queryByText('Hips')).toBeNull();
    expect(block.getByRole('img')).toHaveAttribute('aria-label', 'Waist, cm: 2 measurements, from 8 Nov to 18 Nov, first 85.2, last 84');
    await user.selectOptions(block.getByLabelText('Measure'), 'Chest');
    expect(block.getByRole('img')).toHaveAttribute('aria-label', 'Chest, cm: 2 measurements, from 8 Nov to 18 Nov, first 100.5, last 101');
    // Numbers only: no verdict.
    expect(block.queryByText(/healthy|normal|optimal|good|bad|should/i)).toBeNull();
  });

  it('draws no line from a single measurement', async () => {
    setup({ gym: { measurements: [TAPE_NOW] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body measurements');
    expect(await block.findByText('Measured on 18 Nov')).toBeInTheDocument();
    expect(block.queryByRole('img')).toBeNull();
    expect(block.getByText('One measurement of this size so far. The line starts with the second.')).toBeInTheDocument();
  });

  it('saves the typed centimetres as exact millimetres', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const block = await panel('Body measurements');
    await user.click(await block.findByRole('button', { name: 'Add the first sizes' }));
    await user.type(block.getByLabelText('Neck, cm'), '38.5');
    await user.type(block.getByLabelText('Waist, cm'), '84,5');
    await user.click(block.getByRole('button', { name: 'Save the sizes' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/body-measurements/')).toHaveLength(1));
    const put = api.callsTo('PUT', '/gym/body-measurements/')[0];
    expect(put.path).toMatch(/\/gym\/body-measurements\/\d{4}-\d{2}-\d{2}$/);
    expect(put.body).toEqual({ neck_mm: 385, waist_mm: 845 });
    expect(await block.findByText('84.5 cm')).toBeInTheDocument();
    expect(block.queryByRole('form')).toBeNull();
  });

  it('names the sizes that are not numbers and sends nothing', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const block = await panel('Body measurements');
    await user.click(await block.findByRole('button', { name: 'Add the first sizes' }));
    await user.type(block.getByLabelText('Waist, cm'), 'wide');
    await user.type(block.getByLabelText('Neck, cm'), '5');
    await user.click(block.getByRole('button', { name: 'Save the sizes' }));
    expect(await block.findByRole('alert')).toHaveTextContent('Check these sizes: Neck, Waist.');
    expect(api.callsTo('PUT', '/gym/body-measurements/')).toHaveLength(0);
  });

  it('edits a row whole, says a day with sizes is replaced, and deletes only after a second click', async () => {
    const user = userEvent.setup();
    const api = setup({ gym: { measurements: [TAPE_NOW, TAPE_BEFORE] } as Partial<GymData> });
    renderAt(PATH);
    const block = await panel('Body measurements');
    await user.click(await block.findByRole('button', { name: 'Edit 2026-11-08' }));
    const waist = block.getByLabelText('Waist, cm');
    expect(waist).toHaveValue('85.2');
    expect(block.queryByText('Sizes of this day exist: saving replaces them whole.')).toBeNull();
    fireEvent.change(block.getByLabelText('Day'), { target: { value: '2026-11-18' } });
    expect(block.getByText('Sizes of this day exist: saving replaces them whole.')).toBeInTheDocument();
    fireEvent.change(block.getByLabelText('Day'), { target: { value: '2026-11-08' } });
    await user.clear(waist);
    await user.type(waist, '85');
    await user.click(block.getByRole('button', { name: 'Save the sizes' }));
    await waitFor(() => expect(api.callsTo('PUT', '/gym/body-measurements/2026-11-08')).toHaveLength(1));
    expect(api.callsTo('PUT', '/gym/body-measurements/2026-11-08')[0].body).toEqual({ neck_mm: 385, chest_mm: 1005, waist_mm: 850 });

    await user.click(await block.findByRole('button', { name: 'Delete 2026-11-08' }));
    expect(api.callsTo('DELETE', '/gym/body-measurements/')).toHaveLength(0);
    await user.click(block.getByRole('button', { name: 'Delete for sure 2026-11-08' }));
    await waitFor(() => expect(api.callsTo('DELETE', '/gym/body-measurements/2026-11-08')).toHaveLength(1));
    await waitFor(() => expect(block.queryByRole('button', { name: 'Edit 2026-11-08' })).toBeNull());
  });

  it('speaks Russian when the language is Russian', async () => {
    setup({ gym: { measurements: [TAPE_NOW] } as Partial<GymData> }, 'ru');
    renderAt(PATH);
    const block = await panel('Размеры тела');
    expect(await block.findByText('Талия')).toBeInTheDocument();
    expect(block.getByText('84 см')).toBeInTheDocument();
  });
});
