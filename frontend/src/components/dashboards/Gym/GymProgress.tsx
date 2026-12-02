import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import type { BodyWeight, ExerciseSummary, GymSummary, SeriesPoint } from '../../../services/dashboards/gymApi';
import { bodyWeightSeries, setChip, sideKind } from '../../../services/dashboards/gymModel';
import { formatKg } from '../../../services/dashboards/gymWeight';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import LineChart from './LineChart';
import styles from './Gym.module.css';

export interface GymProgressProps {
  readonly summary: Kept<GymSummary>;
  readonly bodyWeights: Kept<BodyWeight[]>;
}

const topWeight = (point: SeriesPoint): number | null => point.topWeightG;
const topLevel = (point: SeriesPoint): number | null => point.topLevel;
const volume = (point: SeriesPoint): number | null => (point.volumeG > 0 ? point.volumeG : null);

/** The exercise most recently trained: what the picker starts on. */
const latest = (exercises: readonly ExerciseSummary[]): ExerciseSummary | null =>
  exercises.reduce<ExerciseSummary | null>((best, exercise) => (best === null || (exercise.lastDay ?? '') > (best.lastDay ?? '') ? exercise : best), null);

/** One exercise over time: the top weight (or level) and the volume of each workout as lines, with the best set and the estimated one-rep max beside them; the body weight has its own line. */
const GymProgress: React.FC<GymProgressProps> = ({ summary, bodyWeights }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const p = g.progress;
  const [picked, setPicked] = useState<string | null>(null);
  const exercises = summary.value?.exercises ?? [];
  const current = exercises.find((exercise) => exercise.id === picked) ?? latest(exercises);
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });
  const kgText = (grams: number) => `${formatKg(grams)} ${g.kg}`;

  /** One chart, or a plain sentence while there are fewer than two points to join. */
  const chartOf = (title: string, series: readonly SeriesPoint[], pick: (point: SeriesPoint) => number | null, format: (value: number) => string, unitText: (value: number) => string, template: string = p.chartLabel) => {
    const known = series.flatMap((point) => {
      const value = pick(point);
      return value === null ? [] : [{ day: point.day, value }];
    });
    const summaryText =
      known.length === 0
        ? fill(p.noPoints, { what: title })
        : fill(template, { what: title, n: known.length, from: day(known[0].day), to: day(known[known.length - 1].day), first: unitText(known[0].value), last: unitText(known[known.length - 1].value) });
    return (
      <figure className={styles.chartBox}>
        <figcaption className={styles.meta}>{title}</figcaption>
        {known.length >= 2 ? (
          <LineChart series={series} pick={pick} label={summaryText} format={format} dayLabel={day} />
        ) : known.length === 1 ? (
          <p className={styles.emptyChart}>{fill(p.oneWorkout, { value: unitText(known[0].value), day: day(known[0].day) })}</p>
        ) : (
          <p className={styles.emptyChart}>{summaryText}</p>
        )}
      </figure>
    );
  };

  const body = (exercise: ExerciseSummary) => {
    const hasWeights = exercise.series.some((point) => point.topWeightG !== null);
    const best = exercise.bestSet;
    const bestText = best ? (best.weightG !== null ? `${kgText(best.weightG)}${best.reps === null ? '' : ` × ${best.reps}`}` : setChip(best, { level: g.last.level })) : '';
    const side = sideKind(exercise);
    const estimate = exercise.est1rmG === null ? p.noFigure : `${kgText(Math.round(exercise.est1rmG / 10) * 10)}${exercise.barG ? ` (${fill(p.withBar, { kg: formatKg(exercise.barG) })})` : side ? ` (${g.sides[side]})` : ''}`;
    const figure = (label: string, value: string) => (
      <li className={styles.figure}>
        <span className={styles.figureLabel}>{label}</span>
        <span className={styles.figureValue}>{value}</span>
      </li>
    );
    return (
      <>
        <ul className={styles.figures}>
          {figure(p.bestSet, bestText !== '' ? bestText : p.noFigure)}
          {figure(p.est1rm, estimate)}
          {figure(p.workouts, String(exercise.workouts))}
          {figure(p.lastDay, exercise.lastDay ? day(exercise.lastDay) : p.noFigure)}
        </ul>
        <div className={styles.charts}>
          {hasWeights ? chartOf(p.topWeight, exercise.series, topWeight, formatKg, kgText) : chartOf(p.topLevel, exercise.series, topLevel, String, String)}
          {chartOf(p.volume, exercise.series, volume, formatKg, kgText)}
        </div>
        <table className="sr-only">
          <caption>{p.tableCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{p.day}</th>
              <th scope="col">{hasWeights ? p.topWeight : p.topLevel}</th>
              <th scope="col">{p.volume}</th>
            </tr>
          </thead>
          <tbody>
            {exercise.series.map((point) => (
              <tr key={point.day}>
                <th scope="row">{point.day}</th>
                <td>{hasWeights ? (point.topWeightG === null ? p.noFigure : kgText(point.topWeightG)) : point.topLevel === null ? p.noFigure : String(point.topLevel)}</td>
                <td>{point.volumeG > 0 ? kgText(point.volumeG) : p.noFigure}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  };

  const weightSeries = bodyWeightSeries(bodyWeights.value ?? []);

  return (
    <section aria-labelledby="gym-progress-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-progress-title" className={styles.title}>
          {p.title}
        </h2>
        {summary.value && current && (
          <label className={styles.headSelect}>
            <span className="sr-only">{p.pick}</span>
            <select className={styles.select} value={current.id} onChange={(event) => setPicked(event.target.value)}>
              {exercises.map((exercise) => (
                <option key={exercise.id} value={exercise.id}>
                  {exercise.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className={styles.body}>
        {summary.status === 'loading' && <LoadingBlock rows={4} />}
        {summary.status === 'error' && <InlineError message={p.failed} onRetry={() => void summary.reload()} />}
        {summary.value && !current && <p className={styles.none}>{p.empty}</p>}
        {summary.value && current && body(current)}
        {weightSeries.length >= 2 && <div className={styles.charts}>{chartOf(g.bodyWeight.chart, weightSeries, topWeight, formatKg, kgText, g.bodyWeight.chartLabel)}</div>}
      </div>
    </section>
  );
};

export default GymProgress;
