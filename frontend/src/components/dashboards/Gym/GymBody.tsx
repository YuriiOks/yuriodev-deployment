import React, { Suspense, lazy, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { fill } from '../../../services/dashboards/calendarLabels';
import { formatDate } from '../../../services/dashboards/dateFormat';
import { GROUP_OF, MUSCLE_GROUPS, MUSCLES, type GymSummary, type MuscleGroup, type MuscleId, type MuscleSummary } from '../../../services/dashboards/gymApi';
import { heatLevel, setsLabel, thisWeekHalfSets, type HeatLevel, type HeatMode } from '../../../services/dashboards/gymModel';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import BodyMap, { MAX_ZOOM, MIN_ZOOM, type MapView } from './BodyMap';
import { usePhotoSources } from '../../../hooks/usePhotoSources';
import type { HeadPhotos3D } from './Body3D/Body3D';
import { STRINGS_3D } from './Body3D/strings3d';
import styles from './Body.module.css';

export interface GymBodyProps {
  readonly summary: Kept<GymSummary>;
  readonly selected: MuscleId | null;
  readonly onSelect: (muscle: MuscleId) => void;
  /** The owner's pictures for the heads of the front and back figures (2D only); none keeps the drawn head. */
  readonly headPhotos?: HeadPhotos3D | null;
  /** True while the page has not heard which head pictures exist (the 3D view keeps the head free of bone until it does). */
  readonly headPending?: boolean;
}

const LEVELS = [1, 2, 3, 4, 5] as const;
const VIEWS: readonly MapView[] = ['both', 'front', 'back'];
const ZOOM_STEP = 0.5;

/** A phone starts on one figure (it then fills the panel); a wide screen on both. */
const initialView = (): MapView => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 40rem)').matches ? 'front' : 'both');

// The 3D view (and three.js with it) is a separate chunk, fetched only when 3D is chosen.
const Body3D = lazy(() => import('./Body3D/Body3D'));

/** The body map panel: front and back figures coloured by this week's load or by the days since, a switch between the two, the legend, and the same figures as a list (the keyboard's and the screen reader's way in). */
const GymBody: React.FC<GymBodyProps> = ({ summary, selected, onSelect, headPhotos = null, headPending = false }) => {
  const { t, lang } = useDashboardLang();
  const m = t.gym.map;
  const s3 = STRINGS_3D[lang];
  // The 2D figure gets the pictures' own bytes from the shared cache (one download for the 2D figure, the editor and the 3D head, started as
  // soon as the placement list is known); the 3D head asks the same cache by address.
  const photos2d = usePhotoSources(headPhotos);
  // A head waits (a faint outline) while the list of pictures is not known, or while a listed picture's bytes are not here yet.
  const headWaiting = {
    front: headPending || (headPhotos?.front !== undefined && photos2d?.front === undefined),
    back: headPending || (headPhotos?.back !== undefined && photos2d?.back === undefined),
  };
  const [dim, setDim] = useState<'2d' | '3d'>('2d');
  const [mode, setMode] = useState<HeatMode>('load');
  const [hovered, setHovered] = useState<MuscleId | null>(null);
  const [view, setView] = useState<MapView>(initialView);
  const [zoom, setZoom] = useState(1);
  const [labels, setLabels] = useState(false);
  const [group, setGroup] = useState<MuscleGroup | null>(null);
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
          <button type="button" className={`${styles.option} ${dim === '2d' ? styles.optionOn : ''}`} aria-pressed={dim === '2d'} onClick={() => setDim('2d')}>
            {s3.view2d}
          </button>
          <button type="button" className={`${styles.option} ${dim === '3d' ? styles.optionOn : ''}`} aria-pressed={dim === '3d'} onClick={() => setDim('3d')}>
            {s3.view3d}
          </button>
        </div>
      </div>
      <div className={styles.body}>
        {dim === '2d' && (
        <div className={styles.tools}>
          <div role="group" aria-label={m.viewLabel} className={styles.segment}>
            {VIEWS.map((id) => (
              <button key={id} type="button" className={`${styles.option} ${view === id ? styles.optionOn : ''}`} aria-pressed={view === id} onClick={() => setView(id)}>
                {id === 'both' ? m.both : id === 'front' ? m.front : m.back}
              </button>
            ))}
          </div>
          <div role="group" aria-label={m.zoomLabel} className={styles.segment}>
            <button type="button" className={styles.option} aria-label={m.zoomOut} disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}>
              -
            </button>
            <button type="button" className={styles.option} aria-label={m.zoomIn} disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}>
              +
            </button>
            <button type="button" className={styles.option} disabled={zoom === 1} onClick={() => setZoom(1)}>
              {m.zoomReset}
            </button>
          </div>
          <span className={styles.names}>
            <button type="button" className={`${styles.option} ${labels ? styles.optionOn : ''}`} aria-pressed={labels} onClick={() => setLabels((on) => !on)}>
              {m.labelsOn}
            </button>
          </span>
        </div>
        )}
        <div role="group" aria-label={m.groupsLabel} className={styles.groupChips}>
          <button type="button" className={`${styles.chipButton} ${group === null ? styles.chipOn : ''}`} aria-pressed={group === null} onClick={() => setGroup(null)}>
            {m.allGroups}
          </button>
          {MUSCLE_GROUPS.map((id) => (
            <button key={id} type="button" className={`${styles.chipButton} ${group === id ? styles.chipOn : ''}`} aria-pressed={group === id} onClick={() => setGroup(group === id ? null : id)}>
              {t.gym.groups[id]}
            </button>
          ))}
        </div>
        {summary.status === 'loading' && <LoadingBlock rows={6} />}
        {summary.status === 'error' && <InlineError message={m.failed} onRetry={() => void summary.reload()} />}
        {summary.value && (
          <>
            {dim === '3d' ? (
              <Suspense fallback={<p className={styles.note}>{s3.loading}</p>}>
                <Body3D levels={levels} mode={mode} selected={selected} hovered={hovered} group={group} headPhotos={headPhotos} headPending={headPending} onHover={setHovered} onSelect={onSelect} tip={tip} />
              </Suspense>
            ) : (
              <BodyMap levels={levels} mode={mode} selected={selected} hovered={hovered} onHover={setHovered} onSelect={onSelect} tip={tip} name={(id) => t.gym.muscles[id]} frontLabel={m.front} backLabel={m.back} view={view} zoom={zoom} onZoom={setZoom} labels={labels} group={group} headPhotos={photos2d} headWaiting={headWaiting} />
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
            <p className={styles.hint}>{mode === 'load' ? m.hintLoad : m.hintRecovery}</p>
            <ul className={styles.list} aria-label={m.list}>
              {MUSCLES.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    className={`${styles.item} ${group !== null && GROUP_OF[id] !== group ? styles.itemDim : ''}`}
                    aria-pressed={selected === id}
                    onClick={() => onSelect(id)}
                    onPointerEnter={() => setHovered(id)}
                    onPointerLeave={() => setHovered(null)}
                    onFocus={() => setHovered(id)}
                    onBlur={() => setHovered(null)}
                  >
                    <span className={styles.swatch} data-scale={mode} data-level={levels[id]} aria-hidden="true" />
                    <span className={styles.itemName}>{t.gym.muscles[id]}</span>
                    <span className={`${styles.itemValue} ${styles.num}`} data-zero={levels[id] === 0}>
                      {valueText(id)}
                    </span>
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
