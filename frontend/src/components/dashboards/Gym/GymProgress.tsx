import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import type { ExerciseSummary, GymSummary, SeriesPoint } from '../../../services/dashboards/gymApi';
import { buildChart, setChip, type Chart } from '../../../services/dashboards/gymModel';
import { formatKg } from '../../../services/dashboards/gymWeight';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import LineChart from './LineChart';
import styles from './Gym.module.css';

export interface GymProgressProps {
  readonly summary: Kept<GymSummary>;
}

const topWeight = (point: SeriesPoint): number | null => point.topWeightG;
const volume = (point: SeriesPoint): number | null => (point.volumeG > 0 ? point.volumeG : null);

/** The exercise most recently trained: what the picker starts on. */
const latest = (exercises: readonly ExerciseSummary[]): ExerciseSummary | null =>
  exercises.reduce<ExerciseSummary | null>((best, exercise) => (best === null || (exercise.lastDay ?? '') > (best.lastDay ?? '') ? exercise : best), null);

/** One exercise over time: the top weight and the volume of each workout as hand-drawn lines, with the best set and the estimated one-rep max beside them. */
const GymProgress: React.FC<GymProgressProps> = ({ summary }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const p = g.progress;
  const [picked, setPicked] = useState<string | null>(null);
  const exercises = summary.value?.exercises ?? [];
  const current = exercises.find((exercise) => exercise.id === picked) ?? latest(exercises);
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });
  const kgText = (grams: number) => `${formatKg(grams)} ${g.kg}`;

  const describe = (what: string, chart: Chart): string =>
    chart.points.length === 0
      ? fill(p.noPoints, { what })
      : fill(p.chartLabel, {
          what,
          n: chart.points.length,
          from: day(chart.points[0].day),
          to: day(chart.points[chart.points.length - 1].day),
          first: kgText(chart.points[0].value),
          last: kgText(chart.points[chart.points.length - 1].value),
        });

  const figure = (label: string, value: string) => (
    <li className={styles.figure}>
      <span className={styles.figureLabel}>{label}</span>
      <span className={styles.figureValue}>{value}</span>
    </li>
  );

  const body = (exercise: ExerciseSummary) => {
    const weightChart = buildChart(exercise.series, topWeight);
    const volumeChart = buildChart(exercise.series, volume);
    const best = exercise.bestSet;
    const bestText = best ? (best.weightG !== null ? `${kgText(best.weightG)}${best.reps === null ? '' : ` × ${best.reps}`}` : setChip(best, { level: g.last.level })) : '';
    return (
      <>
        <ul className={styles.figures}>
          {figure(p.bestSet, bestText !== '' ? bestText : p.noFigure)}
          {figure(p.est1rm, exercise.est1rmG === null ? p.noFigure : `${kgText(Math.round(exercise.est1rmG / 10) * 10)}${exercise.perSide ? ` (${p.perHand})` : ''}`)}
          {figure(p.workouts, String(exercise.workouts))}
          {figure(p.lastDay, exercise.lastDay ? day(exercise.lastDay) : p.noFigure)}
        </ul>
        <div className={styles.charts}>
          <figure>
            <figcaption className={styles.meta}>{p.topWeight}</figcaption>
            {weightChart.points.length > 0 ? <LineChart chart={weightChart} label={describe(p.topWeight, weightChart)} format={formatKg} /> : <p className={styles.none}>{describe(p.topWeight, weightChart)}</p>}
          </figure>
          <figure>
            <figcaption className={styles.meta}>{p.volume}</figcaption>
            {volumeChart.points.length > 0 ? <LineChart chart={volumeChart} label={describe(p.volume, volumeChart)} format={formatKg} /> : <p className={styles.none}>{describe(p.volume, volumeChart)}</p>}
          </figure>
        </div>
        <table className="sr-only">
          <caption>{p.tableCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{p.day}</th>
              <th scope="col">{p.topWeight}</th>
              <th scope="col">{p.volume}</th>
            </tr>
          </thead>
          <tbody>
            {exercise.series.map((point) => (
              <tr key={point.day}>
                <th scope="row">{point.day}</th>
                <td>{point.topWeightG === null ? p.noFigure : kgText(point.topWeightG)}</td>
                <td>{point.volumeG > 0 ? kgText(point.volumeG) : p.noFigure}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  };

  return (
    <section aria-labelledby="gym-progress-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-progress-title" className={styles.title}>
          {p.title}
        </h2>
      </div>
      <div className={styles.body}>
        {summary.status === 'loading' && <LoadingBlock rows={4} />}
        {summary.status === 'error' && <InlineError message={p.failed} onRetry={() => void summary.reload()} />}
        {summary.value && !current && <p className={styles.none}>{p.empty}</p>}
        {summary.value && current && (
          <>
            <label className={styles.field}>
              <span className={styles.label}>{p.pick}</span>
              <select className={styles.select} value={current.id} onChange={(event) => setPicked(event.target.value)}>
                {exercises.map((exercise) => (
                  <option key={exercise.id} value={exercise.id}>
                    {exercise.name}
                  </option>
                ))}
              </select>
            </label>
            {body(current)}
          </>
        )}
      </div>
    </section>
  );
};

export default GymProgress;
