import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type GymData } from '../test/dashboardsApiMock';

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

const muscleRow = (id: string, group: string, lastDay: string | null, daysSince: number | null, last: number) => ({ id, group, last_day: lastDay, days_since: daysSince, weeks: [week('2026-11-16', 0), week('2026-11-23', last)] });

const W1 = workout('w-2', '2026-11-20', 'Push day', 4, [
  entry('w-2-e0', 'chest-press-machine', 'Chest press machine', 'Seat 4', [set('w-2-e0s0', 20000, 12, { warmup: true }), set('w-2-e0s1', 40000, 10), set('w-2-e0s2', 42500, 8)]),
  entry('w-2-e1', 'crunches', 'Crunches', null, [set('w-2-e1s0', null, 20)]),
]);
const W0 = workout('w-1', '2026-11-13', null, null, [entry('w-1-e0', 'pec-fly-machine', 'Pec fly machine', null, [set('w-1-e0s0', 35000, 12)])]);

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
    ],
    workouts: [structuredClone(W1), structuredClone(W0)],
    summary: {
      as_of: '2026-11-23',
      weeks: 2,
      week_starts: ['2026-11-16', '2026-11-23'],
      muscles: [muscleRow('chest', 'chest', '2026-11-20', 3, 5), muscleRow('triceps', 'arms', '2026-11-20', 3, 2), muscleRow('abs', 'core', '2026-11-20', 1, 2), muscleRow('quads', 'legs', null, null, 0)],
      exercises: [
        {
          id: 'chest-press-machine',
          name: 'Chest press machine',
          equipment: 'machine',
          per_side: false,
          last_day: '2026-11-20',
          workouts: 2,
          best_set: { day: '2026-11-20', weight_g: 42500, level: null, reps: 8 },
          est_1rm_g: 53833,
          series: [
            { day: '2026-11-13', top_weight_g: 40000, top_reps: 8, volume_g: 640000, total_reps: 16 },
            { day: '2026-11-20', top_weight_g: 42500, top_reps: 8, volume_g: 740000, total_reps: 18 },
          ],
        },
        {
          id: 'incline-dumbbell-press',
          name: 'Incline dumbbell press',
          equipment: 'dumbbell',
          per_side: true,
          last_day: '2026-11-16',
          workouts: 1,
          best_set: { day: '2026-11-16', weight_g: 17500, level: null, reps: 10 },
          est_1rm_g: 23333,
          series: [{ day: '2026-11-16', top_weight_g: 17500, top_reps: 10, volume_g: 350000, total_reps: 20 }],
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

  it('says so when there is no workout yet', async () => {
    setup({ gym: { workouts: [] } });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByText('No workouts yet. Log the first one below.')).toBeInTheDocument();
  });

  it('lists the muscles by group with days since and this week\'s sets (a bar beside the number, hidden from a screen reader)', async () => {
    setup();
    renderAt(PATH);
    const muscles = await panel('Muscles');
    const chest = await muscles.findByRole('row', { name: /Chest.*3 days ago/ });
    expect(chest).toHaveTextContent('2.5');
    expect(chest.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(muscles.getByRole('row', { name: /Abs.*1 day ago/ })).toBeInTheDocument();
    expect(muscles.getByRole('row', { name: /Quads.*never.*0/ })).toBeInTheDocument();
    expect(muscles.getByText('Legs')).toBeInTheDocument();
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

  it('says so when no exercise has sets yet', async () => {
    setup({ gym: { summary: { as_of: '2026-11-23', weeks: 8, week_starts: [], muscles: [], exercises: [] } } });
    renderAt(PATH);
    const progress = await panel('Progress');
    expect(await progress.findByText('Log a workout and its progress shows here.')).toBeInTheDocument();
  });

  it('lists the history, opens a row to its sets and loads more', async () => {
    const user = userEvent.setup();
    setup({ gym: { workouts: [structuredClone(W1)], more: [structuredClone(W0)] } });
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

  it('shows a retry line when a block cannot be read', async () => {
    setup({ fail: ['gym'] });
    renderAt(PATH);
    const last = await panel('Last workout');
    expect(await last.findByRole('alert')).toHaveTextContent('Could not load the last workout.');
  });

  it('speaks Russian when the language is Russian', async () => {
    setup({}, 'ru');
    renderAt(PATH);
    expect(await panel('Последняя тренировка')).toBeTruthy();
    expect(await panel('Записать тренировку')).toBeTruthy();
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

describe('the Gym page: logging a workout', () => {
  const logPanel = () => panel('Log a workout');
  const pick = async (log: Awaited<ReturnType<typeof logPanel>>, user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(await log.findByRole('button', { name: new RegExp(`^${name}`) }));
    return within(log.getByRole('group', { name }));
  };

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

  it('adds a new exercise inline, posts it and chooses it', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderAt(PATH);
    const log = await logPanel();
    await user.click(await log.findByRole('button', { name: 'New exercise' }));
    const box = within(log.getByRole('group', { name: 'New exercise' }));
    await user.type(box.getByLabelText('Name'), 'Cable row');
    await user.click(within(box.getByRole('group', { name: 'Primary muscles' })).getByRole('checkbox', { name: 'Lats' }));
    await user.click(within(box.getByRole('group', { name: 'Secondary muscles' })).getByRole('checkbox', { name: 'Biceps' }));
    await user.click(box.getByRole('button', { name: 'Add the exercise' }));
    await waitFor(() => expect(api.callsTo('POST', '/gym/exercises')).toHaveLength(1));
    expect(api.callsTo('POST', '/gym/exercises')[0].body).toEqual({
      name: 'Cable row',
      equipment: 'machine',
      per_side: false,
      muscles: [
        { muscle: 'lats', role: 'primary' },
        { muscle: 'biceps', role: 'secondary' },
      ],
    });
    expect(await log.findByRole('group', { name: 'Cable row' })).toBeInTheDocument();
    // The catalogue is asked for again, so the picker lists it too.
    await waitFor(() => expect(api.callsTo('GET', '/gym/exercises').length).toBeGreaterThan(1));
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
    expect(headings.map((heading) => heading.textContent)).toEqual(['Last workout', 'Log a workout', 'Muscles', 'Progress', 'History']);
    for (const name of ['Last workout', 'Log a workout', 'Muscles', 'Progress', 'History']) {
      expect(within(main()).getByRole('region', { name })).toBeInTheDocument();
    }
    await within(main()).findByRole('combobox', { name: 'Exercise' });
    for (const button of within(main()).getAllByRole('button')) expect(button).toHaveAccessibleName();
    for (const chart of within(main()).getAllByRole('img')) expect(chart).toHaveAccessibleName();
  });
});
