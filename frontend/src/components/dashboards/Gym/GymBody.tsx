import React, { Suspense, lazy, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { MUSCLES, type GymSummary, type MuscleId, type MuscleSummary } from '../../../services/dashboards/gymApi';
import { heatLevel, setsLabel, thisWeekHalfSets, type HeatLevel, type HeatMode } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import BodyMap from './BodyMap';
import { STRINGS_3D } from './Body3D/strings3d';
import styles from './Body.module.css';

export interface GymBodyProps {
  readonly summary: Kept<GymSummary>;
  readonly selected: MuscleId | null;
  readonly onSelect: (muscle: MuscleId) => void;
}

const LEVELS = [1, 2, 3, 4, 5] as const;

// The 3D view (and three.js with it) is a separate chunk, fetched only when 3D is chosen.
const Body3D = lazy(() => import('./Body3D/Body3D'));

/** The body map panel: front and back figures coloured by this week's load or by the days since, a switch between the two, the legend, and the same figures as a list (the keyboard's and the screen reader's way in). */
const GymBody: React.FC<GymBodyProps> = ({ summary, selected, onSelect }) => {
  const { t, lang } = useDashboardLang();
  const m = t.gym.map;
  const s3 = STRINGS_3D[lang];
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [mode, setMode] = useState<HeatMode>('load');
  const [hovered, setHovered] = useState<MuscleId | null>(null);
  const muscles = summary.value?.muscles ?? [];
  const byId = new Map<MuscleId, MuscleSummary>(muscles.map((muscle) => [muscle.id, muscle]));
  const levels = Object.fromEntries(MUSCLES.map((id) => [id, byId.has(id) ? heatLevel(byId.get(id) as MuscleSummary, mode) : 0])) as Record<MuscleId, HeatLevel>;

  const daysText = (muscle: MuscleSummary): string => {
    if (muscle.daysSince === null) return m.never;
    if (muscle.daysSince === 0) return m.today;
    if (muscle.daysSince === 1) return m.oneDay;
    return fill(m.days, { n: muscle.daysSince });
  };
  /** The figure of a muscle in the mode's own words: "2.5 sets" or "3 days ago". */
  const valueText = (id: MuscleId): string => {
    const muscle = byId.get(id);
    if (!muscle) return '';
    return mode === 'load' ? fill(m.sets, { n: setsLabel(thisWeekHalfSets(muscle)) }) : daysText(muscle);
  };
  /** The tip of a muscle: its name, the day it was last trained and the kind (and title) of that workout; "never trained" without one. No set counts: they are in the list and the panel. */
  const tip = (id: MuscleId): string => {
    const name = t.gym.muscles[id];
    const muscle = byId.get(id);
    const last = muscle?.lastWorkout ?? null;
    const iso = last?.day ?? muscle?.lastDay ?? null;
    if (iso === null) return `${name} · ${m.neverTrained}`;
    const day = formatDate(new Date(`${iso}T12:00:00`), lang, { weekday: 'short', day: 'numeric', month: 'short' });
    const what = last ? `${t.gym.kinds[last.kind]}${last.title ? `, ${last.title}` : ''}` : '';
    return [name, day, what].filter((part) => part !== '').join(' · ');
  };
  const steps = mode === 'load' ? m.loadSteps : m.recoverySteps;

  return (
    <section aria-labelledby="gym-map-title" className={`${styles.panel} ${styles.heat}`}>
      <div className={styles.head}>
        <h2 id="gym-map-title" className={styles.title}>
          {m.title}
        </h2>
        <div role="group" aria-label={m.modeLabel} className={styles.segment}>
          <button type="button" className={`${styles.option} ${mode === 'load' ? styles.optionOn : ''}`} aria-pressed={mode === 'load'} onClick={() => setMode('load')}>
            {m.load}
          </button>
          <button type="button" className={`${styles.option} ${mode === 'recovery' ? styles.optionOn : ''}`} aria-pressed={mode === 'recovery'} onClick={() => setMode('recovery')}>
            {m.recovery}
          </button>
        </div>
        <div role="group" aria-label={s3.viewLabel} className={styles.segment}>
          <button type="button" className={`${styles.option} ${view === '2d' ? styles.optionOn : ''}`} aria-pressed={view === '2d'} onClick={() => setView('2d')}>
            {s3.view2d}
          </button>
          <button type="button" className={`${styles.option} ${view === '3d' ? styles.optionOn : ''}`} aria-pressed={view === '3d'} onClick={() => setView('3d')}>
            {s3.view3d}
          </button>
        </div>
        <span className={styles.note}>{mode === 'load' ? m.hintLoad : m.hintRecovery}</span>
      </div>
      <div className={styles.body}>
        {summary.status === 'loading' && <LoadingBlock rows={6} />}
        {summary.status === 'error' && <InlineError message={m.failed} onRetry={() => void summary.reload()} />}
        {summary.value && (
          <>
            {view === '3d' ? (
              <Suspense fallback={<p className={styles.note}>{s3.loading}</p>}>
                <Body3D levels={levels} mode={mode} selected={selected} hovered={hovered} onHover={setHovered} onSelect={onSelect} tip={tip} />
              </Suspense>
            ) : (
              <BodyMap levels={levels} mode={mode} selected={selected} hovered={hovered} onHover={setHovered} onSelect={onSelect} tip={tip} frontLabel={m.front} backLabel={m.back} />
            )}
            <ul className={styles.legend} aria-label={m.scale}>
              <li>
                <span className={styles.swatch} data-level="0" aria-hidden="true" />
                {mode === 'load' ? m.none : m.neverTrained}
              </li>
              {LEVELS.map((level) => (
                <li key={level}>
                  <span className={styles.swatch} data-scale={mode} data-level={level} aria-hidden="true" />
                  {steps[level - 1]}
                </li>
              ))}
            </ul>
            <ul className={styles.list} aria-label={m.list}>
              {MUSCLES.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    className={styles.item}
                    aria-pressed={selected === id}
                    onClick={() => onSelect(id)}
                    onPointerEnter={() => setHovered(id)}
                    onPointerLeave={() => setHovered(null)}
                    onFocus={() => setHovered(id)}
                    onBlur={() => setHovered(null)}
                  >
                    <span className={styles.swatch} data-scale={mode} data-level={levels[id]} aria-hidden="true" />
                    <span>{t.gym.muscles[id]}</span>
                    <span className={`${styles.itemValue} ${styles.num}`}>{valueText(id)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
};

export default GymBody;
