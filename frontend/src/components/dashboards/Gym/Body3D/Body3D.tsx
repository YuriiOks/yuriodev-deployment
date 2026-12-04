import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDashboardLang } from '../../../../context/useDashboardLang';
import { GROUP_OF, type MuscleGroup, type MuscleId } from '../../../../services/dashboards/gymApi';
import type { HeatLevel, HeatMode } from '../../../../services/dashboards/gymModel';
import type { HeadPhotos, HeadPhotoView } from '../BodyMap';
import { readBodyPalette } from './bodyColors';
import { loadHeadImageWithRetry } from './headImage';
import { createHeadSync } from './headSync';
import { partName } from './partNames';
import { createBodyScene, type BodyScene, type ViewPreset } from './scene';
import { STRINGS_3D } from './strings3d';
import styles from './Body3D.module.css';

/** The head pictures the 3D view uses: the two of the 2D map and, for 3D only, the side of the head. */
export type HeadPhotos3D = HeadPhotos & { readonly side?: HeadPhotoView };

export interface Body3DProps {
  /** Level per muscle id, as the 2D map gets it. Only these ids can be hovered and picked; any other muscle of the model shows as untrained. */
  readonly levels: Readonly<Record<MuscleId, HeatLevel>>;
  readonly mode: HeatMode;
  readonly selected: MuscleId | null;
  /** The muscle under the pointer or on the keyboard's focus in the list. */
  readonly hovered: MuscleId | null;
  /** The owner's head pictures (the same ones the 2D map shows): put on the model's head when present. Without them the model is as it is. */
  readonly headPhotos?: HeadPhotos3D | null;
  /** True while the page has not yet heard which head pictures exist: the head is kept bare of bone until it knows. */
  readonly headPending?: boolean;
  /** The chosen muscle group: the muscles outside it fade, like the list's. Null: none fade. */
  readonly group: MuscleGroup | null;
  readonly onHover: (muscle: MuscleId | null) => void;
  readonly onSelect: (muscle: MuscleId) => void;
  /** The words of a muscle's tip, the same as on the 2D map. */
  readonly tip: (muscle: MuscleId) => string;
}

type Phase = 'loading' | 'ready' | 'nowebgl' | 'failed';

/** True when the browser can make a WebGL context at all (jsdom and old or locked-down browsers cannot). The probe context is released at once. */
function webglAvailable(): boolean {
  if (typeof window === 'undefined' || !('WebGLRenderingContext' in window)) return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Which way the tip grows from the pointer, so a long one stays inside the stage: away from the nearer side. */
const edgeOf = (x: number, width: number): 'start' | 'middle' | 'end' => (width <= 0 ? 'middle' : x < width / 3 ? 'start' : x > (width * 2) / 3 ? 'end' : 'middle');

const PRESETS: readonly ViewPreset[] = ['front', 'back', 'left', 'right'];

/** The rotatable muscle model. Loaded lazily (this file is the only one that pulls in three), drawn on demand, coloured by the same levels and tokens as the 2D map. */
const Body3D: React.FC<Body3DProps> = ({ levels, mode, selected, hovered, group, headPhotos = null, headPending = false, onHover, onSelect, tip }) => {
  const { lang } = useDashboardLang();
  const s = STRINGS_3D[lang];
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BodyScene | null>(null);
  const [supported] = useState(webglAvailable);
  const [phase, setPhase] = useState<Phase>(supported ? 'loading' : 'nowebgl');
  const [attempt, setAttempt] = useState(0);
  const [pointer, setPointer] = useState<{ readonly id: MuscleId; readonly x: number; readonly y: number; readonly part: string | null } | null>(null);

  // The latest callbacks and ids, read by the scene's event handlers without rebuilding the scene.
  const handlers = useRef({ levels, onHover, onSelect });
  useEffect(() => {
    handlers.current = { levels, onHover, onSelect };
  });

  const isMuscle = useCallback((id: string): id is MuscleId => Object.prototype.hasOwnProperty.call(handlers.current.levels, id), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!supported || !host) return;
    const palette = readBodyPalette(host);
    if (!palette) {
      setPhase('failed');
      return;
    }
    let cancelled = false;
    let created: BodyScene | null = null;
    createBodyScene({
      container: host,
      palette,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onHover: (id, x, y, part = null) => {
        if (id !== null && isMuscle(id)) {
          setPointer({ id, x, y, part });
          handlers.current.onHover(id);
        } else {
          setPointer(null);
          handlers.current.onHover(null);
        }
      },
      onPick: (id) => {
        if (isMuscle(id)) handlers.current.onSelect(id);
      },
    })
      .then((scene) => {
        if (cancelled) {
          scene.dispose();
          return;
        }
        created = scene;
        sceneRef.current = scene;
        setPhase('ready');
      })
      .catch(() => {
        if (!cancelled) setPhase('failed');
      });
    return () => {
      cancelled = true;
      created?.dispose();
      sceneRef.current = null;
    };
  }, [attempt, isMuscle, supported]);

  // Data, selection and hover reach the scene whenever they change (and once it is ready).
  useEffect(() => {
    if (phase === 'ready') sceneRef.current?.setData(levels, mode);
  }, [phase, levels, mode]);
  useEffect(() => {
    if (phase === 'ready') sceneRef.current?.setSelected(selected);
  }, [phase, selected]);
  useEffect(() => {
    if (phase === 'ready') sceneRef.current?.setHovered(hovered);
  }, [phase, hovered]);
  // The head pictures. Which exist (the placement list), the pictures themselves and the scene arrive in any order; headSync keeps
  // the head hidden while pictures are expected, puts them on when they are here, and shows the model as it is when there are none
  // or they cannot be read. The pictures are fetched at once (not after the scene), with one retry.
  const photosRef = useRef(headPhotos);
  useEffect(() => {
    photosRef.current = headPhotos;
  });
  const sync = useRef(createHeadSync());
  useEffect(() => {
    if (phase !== 'ready' || !sceneRef.current) return;
    const current = sync.current;
    current.attach(sceneRef.current);
    return () => current.detach();
  }, [phase]);
  const photoKey = headPhotos ? JSON.stringify(headPhotos) : '';
  useEffect(() => {
    const photos = photosRef.current;
    const current = sync.current;
    if (!photos?.front && !photos?.back && !photos?.side) {
      current.begin(headPending ? 'pending' : 'none');
      return;
    }
    current.begin('loading');
    const controller = new AbortController();
    const load = (photo: HeadPhotoView | undefined) => (photo ? loadHeadImageWithRetry(photo.url, photo.placement, photo, controller.signal).catch(() => null) : Promise.resolve(null));
    void Promise.all([load(photos.front), load(photos.back), load(photos.side)]).then(([front, back, side]) => {
      if (!controller.signal.aborted) current.finish({ front, back, side });
    });
    return () => controller.abort();
  }, [photoKey, headPending]);
  // The muscles of the chosen group keep their colour; the rest fade.
  const inGroup = useMemo(() => (group === null ? null : new Set((Object.keys(levels) as MuscleId[]).filter((id) => GROUP_OF[id] === group))), [group, levels]);
  useEffect(() => {
    if (phase === 'ready') sceneRef.current?.setFocus(inGroup);
  }, [phase, inGroup]);

  // A theme or space switch changes the tokens: read them again (once now, once after the page's colour transition).
  useEffect(() => {
    const host = hostRef.current;
    if (phase !== 'ready' || !host) return;
    let timer = 0;
    const reread = (): void => {
      const palette = readBodyPalette(host);
      if (palette) sceneRef.current?.setPalette(palette);
    };
    const observer = new MutationObserver(() => {
      reread();
      window.clearTimeout(timer);
      timer = window.setTimeout(reread, 300);
    });
    const watch = { attributes: true, attributeFilter: ['data-theme', 'data-space', 'class'] };
    observer.observe(document.documentElement, watch);
    const spaceRoot = host.closest('[data-space]');
    if (spaceRoot) observer.observe(spaceRoot, watch);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [phase]);

  const retry = (): void => {
    setPhase('loading');
    setAttempt((n) => n + 1);
  };
  const ready = phase === 'ready';
  const label = (preset: ViewPreset): string => s[preset];

  return (
    <div className={styles.root} data-phase={phase}>
      {ready && (
        <div role="group" aria-label={s.views} className={styles.views}>
          {PRESETS.map((preset) => (
            <button key={preset} type="button" className={styles.view} onClick={() => sceneRef.current?.setView(preset)}>
              {label(preset)}
            </button>
          ))}
          <button type="button" className={styles.view} onClick={() => sceneRef.current?.reset()}>
            {s.reset}
          </button>
        </div>
      )}
      <div className={styles.stage}>
        <div ref={hostRef} className={styles.host} aria-hidden="true" />
        {phase === 'loading' && (
          <p className={styles.status} role="status">
            {s.loading}
          </p>
        )}
        {phase === 'nowebgl' && (
          <p className={styles.status} role="status">
            {s.noWebgl}
          </p>
        )}
        {phase === 'failed' && (
          <div className={styles.status} role="alert">
            <p className={styles.message}>{s.failed}</p>
            <button type="button" className={styles.retry} onClick={retry}>
              {s.retry}
            </button>
          </div>
        )}
        {ready && pointer && hovered === pointer.id && (
          <span className={styles.tip} aria-hidden="true" data-edge={edgeOf(pointer.x, hostRef.current?.clientWidth ?? 0)} style={{ left: `${pointer.x}px`, top: `${pointer.y}px` }}>
            {partName(pointer.part, lang) !== null && <span className={styles.tipPart}>{partName(pointer.part, lang)}</span>}
            {tip(pointer.id)}
          </span>
        )}
      </div>
      {ready && <p className={styles.hint}>{s.hint}</p>}
    </div>
  );
};

export default Body3D;
