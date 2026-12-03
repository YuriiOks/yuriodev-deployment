import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { compositionSeries, deleteComposition, latestPerDay, formatChange, formatFigure, GROUPS, HEADLINE, SEGMENT_KEYS, SEGMENTS, TRENDS, type Composition, type FigureKey } from '../../../services/dashboards/gymComposition';
import type { SeriesPoint } from '../../../services/dashboards/gymApi';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import CompositionForm from './CompositionForm';
import { showChange, showFigure, unitText } from './compositionText';
import LineChart from './LineChart';
import styles from './Composition.module.css';

export interface GymCompositionProps {
  readonly compositions: Kept<Composition[]>;
  /** Today as "YYYY-MM-DD": the day a new measurement starts on. */
  readonly today: string;
  /** A measurement was saved or deleted: the page asks again for the measurements, the body weights and the summary (a weight is shared). */
  readonly onChanged: () => Promise<void>;
}

const OTHERS: readonly FigureKey[] = [...GROUPS.main, ...GROUPS.makeup, ...GROUPS.other].filter((key) => !(HEADLINE as readonly FigureKey[]).includes(key));
const pick = (point: SeriesPoint): number | null => point.topWeightG;

/**
 * The body-composition block: the latest scale measurement (weight, fat share and skeletal muscle as the headline, the rest in a compact grid,
 * each with its change since the measurement before), two lines over time from the second measurement, the five segments and an add or edit
 * form. Numbers only: nothing is called good, bad or normal.
 */
const GymComposition: React.FC<GymCompositionProps> = ({ compositions, today, onChanged }) => {
  const { t, lang } = useDashboardLang();
  const c = t.gym.composition;
  const items = compositions.value ?? [];
  // The page shows the latest measurement of a day and compares it with the latest of the day before; the others stay in the list below.
  const perDay = latestPerDay(items);
  const latest = perDay[0] ?? null;
  const before = perDay[1] ?? null;
  const [form, setForm] = useState<{ initial: Composition | null } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });

  const saved = async () => {
    setForm(null);
    await onChanged();
  };

  const remove = async (item: Composition) => {
    const target = `${item.day} ${item.time}`;
    if (confirming !== target) {
      setConfirming(target);
      return;
    }
    setFailed(false);
    try {
      await deleteComposition(item.day, item.time);
    } catch {
      setFailed(true);
      return;
    }
    setConfirming(null);
    await onChanged();
  };

  const change = (key: FigureKey, current: Composition) => {
    if (!before || current !== latest) return null;
    const delta = formatChange(current.values[key], before.values[key], key);
    return delta === null ? null : fill(c.since, { delta: showChange(delta, key, c.units), day: day(before.day) });
  };

  const trend = (key: FigureKey) => {
    const series = compositionSeries(perDay, key);
    const known = series.flatMap((point) => (point.topWeightG === null ? [] : [{ day: point.day, value: point.topWeightG }]));
    if (known.length < 2) return null;
    const unit = unitText(key, c.units);
    const title = unit ? `${c.figures[key]}, ${unit}` : c.figures[key];
    const first = known[0];
    const last = known[known.length - 1];
    const label = fill(c.chartLabel, { what: title, n: known.length, from: day(first.day), to: day(last.day), first: formatFigure(first.value, key), last: formatFigure(last.value, key) });
    return (
      <figure key={key} className={styles.chartBox}>
        <figcaption className={styles.meta}>{title}</figcaption>
        <LineChart series={series} pick={pick} label={label} format={(value) => formatFigure(value, key)} dayLabel={day} />
      </figure>
    );
  };

  const latestBlock = (current: Composition) => {
    const sameDay = items.filter((item) => item.day === current.day).length - 1;
    const others = OTHERS.filter((key) => current.values[key] !== null);
    const hasSegments = SEGMENTS.some((segment) => current.values[SEGMENT_KEYS[segment].fat] !== null || current.values[SEGMENT_KEYS[segment].muscle] !== null);
    const cell = (value: number | null, key: FigureKey) => (value === null ? '-' : showFigure(value, key, c.units));
    const plain = (value: number | null, key: FigureKey) => (value === null ? '-' : formatFigure(value, key));
    const trends = TRENDS.map(trend).filter((chart) => chart !== null);
    return (
      <>
        <p className={styles.meta}>{fill(c.measuredAt, { day: day(current.day), time: current.time })}</p>
        {sameDay > 0 && <p className={styles.meta}>{fill(c.sameDay, { n: sameDay })}</p>}
        <div className={styles.headline}>
          {HEADLINE.map((key) => (
            <div key={key} className={styles.tile}>
              <span className={styles.tileLabel}>{c.figures[key]}</span>
              <span className={styles.tileValue}>{cell(current.values[key], key)}</span>
              {change(key, current) && <span className={styles.change}>{change(key, current)}</span>}
            </div>
          ))}
        </div>
        {others.length > 0 && (
          <dl className={styles.grid}>
            {others.map((key) => (
              <div key={key} className={styles.cell}>
                <dt className={styles.cellLabel}>{c.figures[key]}</dt>
                <dd className={styles.cellValue}>
                  {cell(current.values[key], key)}
                  {change(key, current) && <span className={styles.change}> ({change(key, current)})</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {hasSegments && (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption>{c.segmentsTitle}</caption>
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col" className={styles.right}>
                    {c.fat}
                  </th>
                  <th scope="col" className={styles.right}>
                    {c.muscle}
                  </th>
                </tr>
              </thead>
              <tbody>
                {SEGMENTS.map((segment) => (
                  <tr key={segment}>
                    <th scope="row">{c.segmentName[segment]}</th>
                    <td className={`${styles.right} ${styles.num}`}>{plain(current.values[SEGMENT_KEYS[segment].fat], SEGMENT_KEYS[segment].fat)}</td>
                    <td className={`${styles.right} ${styles.num}`}>{plain(current.values[SEGMENT_KEYS[segment].muscle], SEGMENT_KEYS[segment].muscle)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {trends.length > 0 && (
          <>
            <h3 className={styles.subtitle}>{c.trendTitle}</h3>
            <div className={styles.charts}>{trends}</div>
          </>
        )}
      </>
    );
  };

  const history = () => (
    <details className={styles.fold}>
      <summary className={styles.foldTitle}>{c.allTitle}</summary>
      <div className={`${styles.foldBody} ${styles.scroll}`}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t.gym.form.day}</th>
              <th scope="col">{c.timeHeader}</th>
              <th scope="col">{c.sourceHeader}</th>
              <th scope="col" className={styles.right}>
                {c.figures.weightG}
              </th>
              <th scope="col" className={styles.right}>
                {c.figures.fatPm}
              </th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={`${item.day} ${item.time}`}>
                <th scope="row">{item.day}</th>
                <td className={styles.num}>{item.time}</td>
                <td>{c.sources[item.source]}</td>
                <td className={`${styles.right} ${styles.num}`}>{item.values.weightG === null ? '-' : showFigure(item.values.weightG, 'weightG', c.units)}</td>
                <td className={`${styles.right} ${styles.num}`}>{item.values.fatPm === null ? '-' : showFigure(item.values.fatPm, 'fatPm', c.units)}</td>
                <td className={styles.right}>
                  <button type="button" className={styles.rowButton} aria-label={`${c.edit} ${item.day} ${item.time}`} onClick={() => setForm({ initial: item })}>
                    {c.edit}
                  </button>
                  <button
                    type="button"
                    className={confirming === `${item.day} ${item.time}` ? styles.confirm : styles.rowButton}
                    aria-label={`${confirming === `${item.day} ${item.time}` ? c.confirmDelete : c.delete} ${item.day} ${item.time}`}
                    onClick={() => void remove(item)}
                  >
                    {confirming === `${item.day} ${item.time}` ? c.confirmDelete : c.delete}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {failed && (
          <p role="alert" className={styles.error}>
            {c.deleteFailed}
          </p>
        )}
      </div>
    </details>
  );

  return (
    <section aria-labelledby="gym-composition-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-composition-title" className={styles.title}>
          {c.title}
        </h2>
        {compositions.status === 'ready' && latest && !form && (
          <button type="button" className={styles.secondary} onClick={() => setForm({ initial: null })}>
            {c.add}
          </button>
        )}
      </div>
      <div className={styles.body}>
        {compositions.status === 'loading' && <LoadingBlock rows={3} />}
        {compositions.status === 'error' && <InlineError message={c.failed} onRetry={() => void compositions.reload()} />}
        {compositions.status === 'ready' && !latest && !form && (
          <>
            <p className={styles.none}>{c.none}</p>
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => setForm({ initial: null })}>
                {c.addFirst}
              </button>
            </div>
          </>
        )}
        {form && <CompositionForm key={form.initial ? `${form.initial.day} ${form.initial.time}` : 'new'} initial={form.initial} today={today} taken={items.map((item) => `${item.day} ${item.time}`)} onSaved={saved} onCancel={() => setForm(null)} />}
        {latest && latestBlock(latest)}
        {items.length > 0 && history()}
      </div>
    </section>
  );
};

export default GymComposition;
