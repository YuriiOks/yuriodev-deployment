import React, { useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { KINDS, MUSCLES, saveBodyWeight, type BodyWeight, type GymSummary } from '../../../services/dashboards/gymApi';
import { isNeglected, musclesHit } from '../../../services/dashboards/gymModel';
import { formatKg, parseKg } from '../../../services/dashboards/gymWeight';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import styles from './Body.module.css';

export interface GymWeekProps {
  readonly summary: Kept<GymSummary>;
  readonly bodyWeights: Kept<BodyWeight[]>;
  /** Today as "YYYY-MM-DD": the day a typed body weight is logged for. */
  readonly today: string;
  /** A body weight was saved: the page asks for the summary again (its volumes use it). */
  readonly onWeightSaved: () => Promise<void>;
}

const MIN_BODY_G = 20_000;
const MAX_BODY_G = 500_000;

/** The week at a glance: workouts, work sets, muscles hit and the neglected ones, and the body weight with a small form to log today's. */
const GymWeek: React.FC<GymWeekProps> = ({ summary, bodyWeights, today, onWeightSaved }) => {
  const { t, lang } = useDashboardLang();
  const g = t.gym;
  const w = g.week;
  const b = g.bodyWeight;
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<'bad' | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), lang, { day: 'numeric', month: 'short' });

  const range = (starts: readonly string[]): string => {
    const first = starts[starts.length - 1];
    if (!first) return '';
    const end = new Date(`${first}T12:00:00`);
    end.setDate(end.getDate() + 6);
    return `${day(first)} - ${formatDate(end, lang, { day: 'numeric', month: 'short' })}`;
  };

  const daysText = (days: number | null): string => {
    if (days === null) return g.map.never;
    return fill(g.map.days, { n: days });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const grams = parseKg(typed);
    if (grams === null || grams < MIN_BODY_G || grams > MAX_BODY_G) {
      setProblem('bad');
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await saveBodyWeight(today, grams);
    } catch {
      setProblem('failed');
      setSaving(false);
      return;
    }
    setTyped('');
    setSaving(false);
    await Promise.all([bodyWeights.reload(), onWeightSaved()]);
  };

  const weights = bodyWeights.value ?? [];
  const latest = weights[0] ?? null;
  const before = weights[1] ?? null;
  const delta = latest && before ? latest.weightG - before.weightG : 0;

  const stats = (data: GymSummary) => {
    const neglected = data.muscles.filter(isNeglected);
    return (
      <>
        <div className={styles.tile}>
          <span className={styles.tileValue}>{data.currentWeek.workouts}</span>
          <span className={styles.tileLabel}>{w.workouts}</span>
        </div>
        <div className={styles.tile}>
          <span className={styles.tileValue}>{data.currentWeek.workSets}</span>
          <span className={styles.tileLabel}>{w.workSets}</span>
        </div>
        <div className={styles.tile}>
          <span className={styles.tileValue}>{musclesHit(data.muscles)}</span>
          <span className={styles.tileLabel}>
            {w.musclesHit} {fill(w.ofMuscles, { n: MUSCLES.length })}
          </span>
        </div>
        <div className={styles.tile}>
          <span className={styles.tileValue}>{neglected.length}</span>
          <span className={styles.tileLabel}>{w.neglected}</span>
        </div>
        <div className={`${styles.tile} ${styles.tileWide}`}>
          <span className={styles.tileLabel}>{w.planTitle}</span>
          <ul className={styles.late}>
            {KINDS.map((kind) => (
              <li key={kind} className={styles.planItem}>
                {g.kinds[kind]}: {data.plan[kind] > 0 ? fill(w.doneOf, { done: data.done[kind], plan: data.plan[kind] }) : String(data.done[kind])}
              </li>
            ))}
          </ul>
        </div>
        <div className={`${styles.tile} ${styles.tileWide}`}>
          {neglected.length === 0 ? (
            <span className={styles.tileLabel}>{w.allFresh}</span>
          ) : (
            <>
              <span className={styles.tileLabel}>{w.neglectedList}</span>
              {[
                { key: 'never', label: w.neverGroup, muscles: neglected.filter((muscle) => muscle.daysSince === null) },
                { key: 'stale', label: w.staleGroup, muscles: neglected.filter((muscle) => muscle.daysSince !== null) },
              ]
                .filter((part) => part.muscles.length > 0)
                .map((part) => (
                  <p key={part.key} className={styles.lateLine}>
                    <span className={styles.lateLead}>{part.label}:</span>{' '}
                    {part.muscles.map((muscle) => (muscle.daysSince === null ? g.muscles[muscle.id] : `${g.muscles[muscle.id]} (${daysText(muscle.daysSince)})`)).join(', ')}
                  </p>
                ))}
            </>
          )}
        </div>
      </>
    );
  };

  return (
    <section aria-labelledby="gym-week-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-week-title" className={styles.title}>
          {w.title}
        </h2>
        {summary.value && <span className={`${styles.note} ${styles.num}`}>{range(summary.value.weekStarts)}</span>}
      </div>
      <div className={styles.body}>
        {summary.status === 'loading' && <LoadingBlock rows={3} />}
        {summary.status === 'error' && <InlineError message={w.failed} onRetry={() => void summary.reload()} />}
        <div className={styles.tiles}>
          {summary.value && stats(summary.value)}
          <div className={`${styles.tile} ${styles.tileWide}`}>
            <span className={styles.tileLabel}>{b.title}</span>
            {bodyWeights.status === 'error' && <InlineError message={b.failed} onRetry={() => void bodyWeights.reload()} />}
            {bodyWeights.status === 'ready' && !latest && <span className={styles.meta}>{b.none}</span>}
            {latest && (
              <>
                <span className={styles.tileValue}>
                  {formatKg(latest.weightG)} {g.kg}
                </span>
                <span className={styles.meta}>
                  {fill(b.on, { day: day(latest.day) })}
                  {before && delta !== 0 ? ` · ${fill(b.change, { delta: `${delta > 0 ? '+' : '-'}${formatKg(Math.abs(delta))}`, day: day(before.day) })}` : ''}
                </span>
              </>
            )}
            <form className={styles.weightForm} onSubmit={(event) => void submit(event)} noValidate>
              <label className={styles.weightField}>
                <span className={styles.weightLabel}>{b.input}</span>
                <input type="text" inputMode="decimal" className={styles.input} value={typed} placeholder={latest ? formatKg(latest.weightG) : ''} onChange={(event) => setTyped(event.target.value)} />
              </label>
              <button type="submit" className={styles.primary} disabled={saving}>
                {saving ? b.saving : b.save}
              </button>
            </form>
            {problem && (
              <p role="alert" className={styles.error}>
                {problem === 'bad' ? b.bad : b.saveFailed}
              </p>
            )}
            <span className={styles.meta}>{b.note}</span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default GymWeek;
