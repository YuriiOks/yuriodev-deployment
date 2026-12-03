import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { deleteMeasurement, formatSize, formatSizeChange, measurementSeries, previousSize, TAPES, type Measurement, type TapeKey } from '../../../services/dashboards/gymMeasurements';
import type { SeriesPoint } from '../../../services/dashboards/gymApi';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import LineChart from './LineChart';
import MeasurementForm from './MeasurementForm';
import styles from './Composition.module.css';

export interface GymMeasurementsProps {
  readonly measurements: Kept<Measurement[]>;
  /** Today as "YYYY-MM-DD": the day a new row starts on. */
  readonly today: string;
  /** A row was saved or deleted: the page asks again for the measurements. */
  readonly onChanged: () => Promise<void>;
}

const pick = (point: SeriesPoint): number | null => point.topWeightG;
const SHOWN_IN_LIST: readonly TapeKey[] = ['chestMm', 'waistMm', 'hipsMm'];
const DEFAULT_TREND: TapeKey = 'waistMm';

const knownPoints = (items: readonly Measurement[], key: TapeKey) => measurementSeries(items, key).flatMap((point) => (point.topWeightG === null ? [] : [{ day: point.day, value: point.topWeightG }]));

/**
 * The tape-measurement block: the latest sizes in centimetres, each with its change since the measurement before that has the size, a line
 * over time for a size picked from a list (from its second measurement), an add or edit form and every row with Edit and a two-click Delete.
 * Numbers only: nothing is called good, bad or normal.
 */
const GymMeasurements: React.FC<GymMeasurementsProps> = ({ measurements, today, onChanged }) => {
  const { t, lang } = useDashboardLang();
  const c = t.measurements;
  const items = measurements.value ?? [];
  const latest = items[0] ?? null;
  const [form, setForm] = useState<{ initial: Measurement | null } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<TapeKey | null>(null);
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });

  const saved = async () => {
    setForm(null);
    await onChanged();
  };

  const remove = async (target: string) => {
    if (confirming !== target) {
      setConfirming(target);
      return;
    }
    setFailed(false);
    try {
      await deleteMeasurement(target);
    } catch {
      setFailed(true);
      return;
    }
    setConfirming(null);
    await onChanged();
  };

  const trendable = TAPES.map((tape) => tape.key).filter((key) => knownPoints(items, key).length >= 2);
  const trendKey: TapeKey | null = picked && trendable.includes(picked) ? picked : trendable.includes(DEFAULT_TREND) ? DEFAULT_TREND : (trendable[0] ?? null);

  const trend = (key: TapeKey) => {
    const known = knownPoints(items, key);
    const first = known[0];
    const last = known[known.length - 1];
    const title = `${c.names[key]}, ${c.unit}`;
    const label = fill(c.chartLabel, { what: title, n: known.length, from: day(first.day), to: day(last.day), first: formatSize(first.value), last: formatSize(last.value) });
    return (
      <figure className={styles.chartBox}>
        <figcaption className={styles.meta}>{title}</figcaption>
        <LineChart series={measurementSeries(items, key)} pick={pick} label={label} format={formatSize} dayLabel={day} />
      </figure>
    );
  };

  const latestBlock = (current: Measurement) => {
    const known = TAPES.filter((tape) => current.sizes[tape.key] !== null);
    return (
      <>
        <p className={styles.meta}>{fill(c.measuredOn, { day: day(current.day) })}</p>
        <dl className={styles.grid}>
          {known.map((tape) => {
            const value = current.sizes[tape.key] as number;
            const before = previousSize(items, tape.key);
            const delta = before ? formatSizeChange(value, before.value) : null;
            return (
              <div key={tape.key} className={styles.cell}>
                <dt className={styles.cellLabel}>{c.names[tape.key]}</dt>
                <dd className={styles.cellValue}>
                  {formatSize(value)} {c.unit}
                  {delta && before && <span className={styles.change}> ({fill(c.since, { delta: `${delta} ${c.unit}`, day: day(before.day) })})</span>}
                </dd>
              </div>
            );
          })}
        </dl>
        {trendKey ? (
          <>
            <h3 className={styles.subtitle}>{c.trendTitle}</h3>
            <label className={styles.field}>
              <span className={styles.label}>{c.pick}</span>
              <select className={styles.input} value={trendKey} onChange={(event) => setPicked(event.target.value as TapeKey)}>
                {trendable.map((key) => (
                  <option key={key} value={key}>
                    {c.names[key]}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.charts}>{trend(trendKey)}</div>
          </>
        ) : (
          <p className={styles.meta}>{c.oneOnly}</p>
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
              <th scope="col">{c.day}</th>
              {SHOWN_IN_LIST.map((key) => (
                <th key={key} scope="col" className={styles.right}>
                  {c.names[key]}
                </th>
              ))}
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.day}>
                <th scope="row">{item.day}</th>
                {SHOWN_IN_LIST.map((key) => {
                  const size = item.sizes[key];
                  return (
                    <td key={key} className={`${styles.right} ${styles.num}`}>
                      {size === null ? '-' : formatSize(size)}
                    </td>
                  );
                })}
                <td className={styles.right}>
                  <button type="button" className={styles.rowButton} aria-label={`${c.edit} ${item.day}`} onClick={() => setForm({ initial: item })}>
                    {c.edit}
                  </button>
                  <button type="button" className={confirming === item.day ? styles.confirm : styles.rowButton} aria-label={`${confirming === item.day ? c.confirmDelete : c.delete} ${item.day}`} onClick={() => void remove(item.day)}>
                    {confirming === item.day ? c.confirmDelete : c.delete}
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
    <section aria-labelledby="gym-measurements-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-measurements-title" className={styles.title}>
          {c.title}
        </h2>
        {measurements.status === 'ready' && latest && !form && (
          <button type="button" className={styles.secondary} onClick={() => setForm({ initial: null })}>
            {c.add}
          </button>
        )}
      </div>
      <div className={styles.body}>
        {measurements.status === 'loading' && <LoadingBlock rows={3} />}
        {measurements.status === 'error' && <InlineError message={c.failed} onRetry={() => void measurements.reload()} />}
        {measurements.status === 'ready' && !latest && !form && (
          <>
            <p className={styles.none}>{c.none}</p>
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => setForm({ initial: null })}>
                {c.addFirst}
              </button>
            </div>
          </>
        )}
        {form && <MeasurementForm key={form.initial?.day ?? 'new'} initial={form.initial} today={today} days={items.map((item) => item.day)} onSaved={saved} onCancel={() => setForm(null)} />}
        {latest && latestBlock(latest)}
        {items.length > 0 && history()}
      </div>
    </section>
  );
};

export default GymMeasurements;
