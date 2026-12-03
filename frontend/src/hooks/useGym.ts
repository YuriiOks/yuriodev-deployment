import { useCallback, useState } from 'react';
import { fetchBodyWeights, fetchExercises, fetchMuscleDetail, fetchProfile, fetchSummary, fetchWorkouts, type BodyWeight, type Exercise, type GymProfile, type GymSummary, type MuscleDetail, type MuscleId, type Workout, type WorkoutPage } from '../services/dashboards/gymApi';
import { fetchCompositions, type Composition } from '../services/dashboards/gymComposition';
import { fetchMeasurements, type Measurement } from '../services/dashboards/gymMeasurements';
import { fetchPhotos, type HeadPhoto } from '../services/dashboards/gymPhoto';
import { useKeepLast, useOnce, type LoadStatus } from './useFinance';

const loadExercises = (signal: AbortSignal) => fetchExercises(signal);
const loadSummary = (signal: AbortSignal) => fetchSummary(signal);
const loadFirstPage = (signal: AbortSignal) => fetchWorkouts(null, 20, signal);

/** The exercise catalogue (GET /gym/exercises). */
export const useExercises = (enabled: boolean) => useKeepLast(useOnce<Exercise[]>(loadExercises, enabled));

/** The per-muscle and per-exercise figures (GET /gym/summary). */
export const useGymSummary = (enabled: boolean) => useKeepLast(useOnce<GymSummary>(loadSummary, enabled));

const loadProfile = (signal: AbortSignal) => fetchProfile(signal);

/** The owner's profile (GET /gym/profile). */
export const useProfile = (enabled: boolean) => useKeepLast(useOnce<GymProfile>(loadProfile, enabled));

const loadPhotos = (signal: AbortSignal) => fetchPhotos(signal);

/** The saved photos for the figure's head (GET /gym/profile/photo): placements only, never bytes. */
export const usePhotos = (enabled: boolean) => useKeepLast(useOnce<HeadPhoto[]>(loadPhotos, enabled));

const loadBodyWeights = (signal: AbortSignal) => fetchBodyWeights(signal);

/** The body-weight log, newest day first (GET /gym/body-weight). */
export const useBodyWeights = (enabled: boolean) => useKeepLast(useOnce<BodyWeight[]>(loadBodyWeights, enabled));

const loadCompositions = (signal: AbortSignal) => fetchCompositions(signal);

/** The body-composition measurements, newest day first (GET /gym/body-composition). */
export const useCompositions = (enabled: boolean) => useKeepLast(useOnce<Composition[]>(loadCompositions, enabled));

const loadMeasurements = (signal: AbortSignal) => fetchMeasurements(signal);

/** The tape measurements, newest day first (GET /gym/body-measurements). */
export const useMeasurements = (enabled: boolean) => useKeepLast(useOnce<Measurement[]>(loadMeasurements, enabled));

/**
 * One muscle with its weeks and exercises (GET /gym/muscles/{id}), asked when a muscle is picked and again when `version` changes (a workout
 * was saved). The answer of the muscle shown before stays until the new one is in, so the caller checks `value.id`.
 */
export function useMuscleDetail(muscle: MuscleId | null, version: number, enabled: boolean) {
  const load = useCallback((signal: AbortSignal) => (muscle === null ? Promise.reject(new Error('no muscle')) : fetchMuscleDetail(muscle, signal)), [muscle, version]);
  return useKeepLast(useOnce<MuscleDetail>(load, enabled && muscle !== null));
}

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
