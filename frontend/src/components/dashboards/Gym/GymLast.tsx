import React from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { WorkoutsState } from '../../../hooks/useGym';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { setChip, sideKind } from '../../../services/dashboards/gymModel';
import type { Exercise, Workout } from '../../../services/dashboards/gymApi';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Gym.module.css';

export interface GymLastProps {
  readonly workouts: WorkoutsState;
  /** The catalogue: says whether an exercise's weight is per hand or per side (empty until it is loaded). */
  readonly exercises: readonly Exercise[];
  readonly onEdit: (workout: Workout) => void;
}

/** The newest workout: its date and feel, and every exercise with its sets as `weight × reps` chips. */
const GymLast: React.FC<GymLastProps> = ({ workouts, exercises, onEdit }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const latest = workouts.workouts[0] ?? null;
  return (
    <section aria-labelledby="gym-last-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-last-title" className={styles.title}>
          {g.last.title}
        </h2>
      </div>
      <div className={styles.body}>
        {workouts.status === 'loading' && <LoadingBlock rows={3} />}
        {workouts.status === 'error' && <InlineError message={g.last.failed} onRetry={() => void workouts.reload()} />}
        {workouts.status === 'ready' && !latest && <p className={styles.none}>{g.last.empty}</p>}
        {latest && (
          <>
            <div className={styles.workoutHead}>
              <p className={styles.workoutDay}>
                {formatDate(new Date(`${latest.day}T12:00:00`), lang, { weekday: 'short', day: 'numeric', month: 'short' })}
                {latest.title ? ` · ${latest.title}` : ''}
              </p>
              {latest.kind !== 'strength' && <span className={styles.meta}>{g.kinds[latest.kind]}</span>}
              {latest.durationMin !== null && <span className={styles.meta}>{fill(g.minutes, { n: latest.durationMin })}</span>}
              {latest.feel !== null && <span className={styles.meta}>{fill(g.last.feel, { n: latest.feel })}</span>}
              <button type="button" className={styles.secondary} onClick={() => onEdit(latest)}>
                {g.last.edit}
              </button>
            </div>
            {latest.entries.length === 0 && latest.note && <p className={styles.meta}>{latest.note}</p>}
            <ul className={styles.exercises}>
              {latest.entries.map((entry) => {
                const known = exercises.find((exercise) => exercise.id === entry.exerciseId);
                const side = known ? sideKind(known) : null;
                return (
                <li key={entry.id}>
                  <h3 className={styles.exerciseName}>
                    {entry.exerciseName}
                    {side && (
                      <>
                        {' '}
                        <span className={styles.exerciseTag}>{g.sides[side]}</span>
                      </>
                    )}
                  </h3>
                  {entry.setup && (
                    <p className={styles.meta}>
                      {g.last.setup}: {entry.setup}
                    </p>
                  )}
                  <ul className={styles.chips}>
                    {entry.sets.map((set) => (
                      <li key={set.id} className={styles.chip} data-warmup={set.warmup}>
                        <span>{setChip(set, { level: g.last.level })}</span>
                        {set.warmup && <span>{g.last.warmup}</span>}
                      </li>
                    ))}
                  </ul>
                </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
};

export default GymLast;
