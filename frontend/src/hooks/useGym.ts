import { useCallback, useState } from 'react';
import { fetchExercises, fetchSummary, fetchWorkouts, type Exercise, type GymSummary, type Workout, type WorkoutPage } from '../services/dashboards/gymApi';
import { useKeepLast, useOnce, type LoadStatus } from './useFinance';

const loadExercises = (signal: AbortSignal) => fetchExercises(signal);
const loadSummary = (signal: AbortSignal) => fetchSummary(signal);
const loadFirstPage = (signal: AbortSignal) => fetchWorkouts(null, 20, signal);

/** The exercise catalogue (GET /gym/exercises). */
export const useExercises = (enabled: boolean) => useKeepLast(useOnce<Exercise[]>(loadExercises, enabled));

/** The per-muscle and per-exercise figures (GET /gym/summary). */
export const useGymSummary = (enabled: boolean) => useKeepLast(useOnce<GymSummary>(loadSummary, enabled));

interface Extra {
  /** The first page these rows were appended to: a new first page (after a change) drops them. */
  readonly base: WorkoutPage;
  readonly items: readonly Workout[];
  readonly cursor: string | null;
}

export interface WorkoutsState {
  readonly status: LoadStatus;
  readonly workouts: readonly Workout[];
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly moreFailed: boolean;
  readonly refreshFailed: boolean;
  /** Asks the first page again (resolves when it is in). */
  readonly reload: () => Promise<void>;
  readonly loadMore: () => void;
}

/** The workouts, newest first: the first page, and the next ones appended with the server's cursor. */
export function useWorkouts(enabled: boolean): WorkoutsState {
  const first = useKeepLast(useOnce<WorkoutPage>(loadFirstPage, enabled));
  const [extra, setExtra] = useState<Extra | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const page = first.value;
  const held = extra && page && extra.base === page ? extra : null;
  const cursor = held ? held.cursor : (page?.nextCursor ?? null);
  const loadMore = useCallback(() => {
    if (!page || !cursor || busy) return;
    setBusy(true);
    setFailed(false);
    fetchWorkouts(cursor).then(
      (next) => {
        setExtra({ base: page, items: [...(held?.items ?? []), ...next.workouts], cursor: next.nextCursor });
        setBusy(false);
      },
      () => {
        setFailed(true);
        setBusy(false);
      },
    );
  }, [page, cursor, busy, held]);
  return {
    status: first.status,
    workouts: page ? [...page.workouts, ...(held?.items ?? [])] : [],
    hasMore: cursor !== null,
    loadingMore: busy,
    moreFailed: failed,
    refreshFailed: first.refreshFailed,
    reload: first.reload,
    loadMore,
  };
}
