import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { WorkoutsState } from '../../../hooks/useGym';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { deleteWorkout, type Workout } from '../../../services/dashboards/gymApi';
import { setChip, setCount } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Gym.module.css';

export interface GymHistoryProps {
  readonly workouts: WorkoutsState;
  readonly onEdit: (workout: Workout) => void;
  /** A workout was deleted: the page asks for its lists again. */
  readonly onChanged: () => Promise<void>;
}

/** Every workout, newest first, as a table; a row opens to its exercises and sets. Delete asks twice. */
const GymHistory: React.FC<GymHistoryProps> = ({ workouts, onEdit, onChanged }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const h = g.history;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const dayText = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short', year: 'numeric' });

  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const remove = async (workout: Workout) => {
    if (confirming !== workout.id) {
      setConfirming(workout.id);
      setFailed(false);
      return;
    }
    try {
      await deleteWorkout(workout.id);
    } catch {
      setFailed(true);
      setConfirming(null);
      return;
    }
    setConfirming(null);
    await onChanged();
  };

  return (
    <section aria-labelledby="gym-history-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-history-title" className={styles.title}>
          {h.title}
        </h2>
      </div>
      <div className={styles.body}>
        {workouts.status === 'loading' && <LoadingBlock rows={4} />}
        {workouts.status === 'error' && <InlineError message={h.failed} onRetry={() => void workouts.reload()} />}
        {failed && <InlineError message={h.removeFailed} />}
        {workouts.status === 'ready' && workouts.workouts.length === 0 && <p className={styles.none}>{h.empty}</p>}
        {workouts.workouts.length > 0 && (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{h.date}</th>
                  <th scope="col">{h.workoutTitle}</th>
                  <th scope="col">{h.feel}</th>
                  <th scope="col" className={styles.right}>
                    {h.exercises}
                  </th>
                  <th scope="col" className={styles.right}>
                    {h.sets}
                  </th>
                  <th scope="col">{h.actions}</th>
                </tr>
              </thead>
              <tbody>
                {workouts.workouts.flatMap((workout) => {
                  const expanded = open.has(workout.id);
                  const label = dayText(workout.day);
                  const rows = [
                    <tr key={workout.id}>
                      <th scope="row">
                        <button type="button" className={styles.rowButton} aria-expanded={expanded} aria-label={fill(expanded ? h.collapse : h.expand, { day: label })} onClick={() => toggle(workout.id)}>
                          <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> {label}
                        </button>
                      </th>
                      <td>
                        {workout.title ?? (workout.kind === 'strength' ? h.untitled : '')}
                        {workout.kind !== 'strength' && (
                          <>
                            {workout.title !== null ? ' ' : ''}
                            <span className={styles.pill}>{g.kinds[workout.kind]}</span>
                          </>
                        )}
                        {workout.durationMin !== null ? ` · ${fill(g.minutes, { n: workout.durationMin })}` : ''}
                      </td>
                      <td className={styles.num}>{workout.feel === null ? '–' : `${workout.feel}/5`}</td>
                      <td className={`${styles.num} ${styles.right}`}>{workout.entries.length}</td>
                      <td className={`${styles.num} ${styles.right}`}>{setCount(workout)}</td>
                      <td>
                        <div className={styles.setRowActions}>
                          <button type="button" className={styles.ghost} onClick={() => onEdit(workout)}>
                            {h.edit}
                          </button>
                          <button type="button" className={confirming === workout.id ? styles.confirm : styles.ghost} onClick={() => void remove(workout)}>
                            {confirming === workout.id ? h.confirmRemove : h.remove}
                          </button>
                        </div>
                      </td>
                    </tr>,
                  ];
                  if (expanded) {
                    rows.push(
                      <tr key={`${workout.id}-sets`} className={styles.detail}>
                        <td colSpan={6}>
                          <ul className={styles.exercises}>
                            {workout.entries.map((entry) => (
                              <li key={entry.id}>
                                <p className={styles.exerciseName}>{entry.exerciseName}</p>
                                <ul className={styles.chips}>
                                  {entry.sets.map((set) => (
                                    <li key={set.id} className={styles.chip} data-warmup={set.warmup}>
                                      <span>{setChip(set, { level: g.last.level })}</span>
                                      {set.warmup && <span>{g.last.warmup}</span>}
                                    </li>
                                  ))}
                                </ul>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>,
                    );
                  }
                  return rows;
                })}
              </tbody>
            </table>
          </div>
        )}
        {workouts.moreFailed && <InlineError message={h.moreFailed} onRetry={workouts.loadMore} />}
        {workouts.hasMore && (
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} disabled={workouts.loadingMore} onClick={workouts.loadMore}>
              {workouts.loadingMore ? h.loadingMore : h.loadMore}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

export default GymHistory;
