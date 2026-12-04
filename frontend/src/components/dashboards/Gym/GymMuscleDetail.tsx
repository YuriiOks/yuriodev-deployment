import React from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import type { MuscleDetail, MuscleExercise, MuscleId } from '../../../services/dashboards/gymApi';
import { setChip, setsLabel, sideKind } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Body.module.css';

export interface GymMuscleDetailProps {
  readonly selected: MuscleId | null;
  readonly detail: Kept<MuscleDetail>;
}

/** The chosen muscle: when it was last trained, its sets per week for the weeks asked for, and the exercises that train it with the sets of the last time. */
const GymMuscleDetail: React.FC<GymMuscleDetailProps> = ({ selected, detail }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const d = g.detail;
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });
  // The answer of the muscle chosen before stays on screen while the new one is asked for: it is shown only for its own muscle.
  const own = detail.value && detail.value.id === selected ? detail.value : null;
  const failed = detail.status === 'error' || detail.refreshFailed;

  const ago = (muscle: MuscleDetail): string => {
    if (muscle.daysSince === 0) return g.map.today;
    if (muscle.daysSince === 1) return g.map.oneDay;
    return fill(g.map.days, { n: muscle.daysSince ?? 0 });
  };

  const exerciseRow = (exercise: MuscleExercise) => {
    const side = sideKind(exercise);
    return (
      <li key={exercise.id} className={styles.exercise}>
        <span className={styles.exerciseHead}>
          <span>{exercise.name}</span>
          {side && <span className={styles.exerciseNote}>{g.sides[side]}</span>}
          <span className={styles.exerciseNote}>{exercise.lastDay ? fill(d.lastTime, { day: day(exercise.lastDay) }) : d.notDone}</span>
        </span>
        {exercise.lastSets.length > 0 && (
          <ul className={styles.chips}>
            {exercise.lastSets.map((set, index) => (
              <li key={index} className={styles.chip}>
                {setChip(set, { level: g.last.level })}
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const body = (muscle: MuscleDetail) => {
    const top = Math.max(1, ...muscle.weeks.map((week) => week.halfSets));
    const primary = muscle.exercises.filter((exercise) => exercise.role === 'primary');
    const secondary = muscle.exercises.filter((exercise) => exercise.role === 'secondary');
    const last = muscle.weeks.length - 1;
    return (
      <div className={styles.stack}>
        <div className={styles.stack}>
          <span className={styles.pill}>{g.groups[muscle.group]}</span>
          <p className={styles.name}>{g.muscles[muscle.id]}</p>
          <p className={styles.meta}>{muscle.lastDay && muscle.daysSince !== null ? fill(d.trainedAgo, { when: ago(muscle), day: day(muscle.lastDay) }) : d.notTrained}</p>
        </div>
        <p className={styles.sub}>{fill(d.weeks, { n: muscle.weeks.length })}</p>
        <ol className={styles.bars} aria-label={fill(d.weeks, { n: muscle.weeks.length })}>
          {muscle.weeks.map((week, index) => (
            <li key={week.weekStart} className={styles.bar} data-now={index === last} data-zero={week.halfSets === 0} aria-label={`${index === last ? d.thisWeek : fill(d.weekOf, { day: day(week.weekStart) })}: ${fill(g.map.sets, { n: setsLabel(week.halfSets) })}`}>
              <span className={styles.num}>{setsLabel(week.halfSets)}</span>
              <span className={styles.barFill} style={{ height: `${Math.round((week.halfSets / top) * 3.5 * 100) / 100}rem` }} />
            </li>
          ))}
        </ol>
        {muscle.exercises.length === 0 && <p className={styles.none}>{d.noExercises}</p>}
        {primary.length > 0 && (
          <>
            <p className={styles.sub}>{d.primary}</p>
            <ul className={styles.exercises}>{primary.map(exerciseRow)}</ul>
          </>
        )}
        {secondary.length > 0 && (
          <>
            <p className={styles.sub}>{d.secondary}</p>
            <ul className={styles.exercises}>{secondary.map(exerciseRow)}</ul>
          </>
        )}
      </div>
    );
  };

  return (
    <section aria-labelledby="gym-detail-title" className={`${styles.panel} ${styles.heat}`}>
      <div className={styles.head}>
        <h2 id="gym-detail-title" className={styles.title}>
          {d.title}
        </h2>
      </div>
      <div className={styles.body} aria-live="polite">
        {selected === null && <p className={styles.none}>{d.empty}</p>}
        {selected !== null && !own && failed && <InlineError message={d.failed} onRetry={() => void detail.reload()} />}
        {selected !== null && !own && !failed && <LoadingBlock rows={4} />}
        {own && body(own)}
      </div>
    </section>
  );
};

export default GymMuscleDetail;
