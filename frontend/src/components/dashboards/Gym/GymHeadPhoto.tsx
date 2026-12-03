import React, { useRef, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { CENTRED, clampPlacement, MAX_SCALE, MIN_SCALE, photoUrl, removePhoto, savePhoto, type HeadPhoto, type Placement } from '../../../services/dashboards/gymPhoto';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import { BODY_W } from './bodyPaths';
import HeadPhotoLayer from './HeadPhotoLayer';
import { HEAD_PATH, headBox } from './headPhoto';
import { ACCEPTED, prepareImage, toBuffer } from './photoImage';
import bodyStyles from './Body.module.css';
import styles from './Gym.module.css';
import photoStyles from './HeadPhoto.module.css';

export interface GymHeadPhotoProps {
  readonly photos: Kept<HeadPhoto[]>;
  /** The photo was saved or removed: the page asks for the photos again, and the figure shows the new one. */
  readonly onChanged: () => Promise<void>;
}

/** What is being placed: a picture (a data: address from a new file, or the saved one) and where it sits in the head. */
interface Draft {
  readonly src: string;
  /** The re-encoded file to upload; null when the saved picture stays and only its placement changes. */
  readonly blob: Blob | null;
  readonly placement: Placement;
}

const BOX = headBox();
const MARGIN = 6;
const VIEW = `${BOX.x - MARGIN} ${BOX.y - MARGIN} ${BOX.width + 2 * MARGIN} ${BOX.height + 2 * MARGIN}`;
const MIRROR = `matrix(-1 0 0 1 ${BODY_W} 0)`;
const KEY_STEP = 25;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

type Problem = 'badType' | 'unreadable' | 'tooLarge' | 'saveFailed' | 'removeFailed' | null;

/** The head-photo panel: choose a picture, drag and zoom it inside the head shape, save, replace or remove it. The figure shows the saved photo in its head. */
const GymHeadPhoto: React.FC<GymHeadPhotoProps> = ({ photos, onChanged }) => {
  const { t } = useDashboardLang();
  const p = t.gym.headPhoto;
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [notice, setNotice] = useState<'saved' | 'removed' | null>(null);
  const [busy, setBusy] = useState(false);

  const saved = photos.value?.find((photo) => photo.slot === 'front') ?? null;
  const shown: Draft | null = draft ?? (saved ? { src: photoUrl('front', saved.version), blob: null, placement: saved } : null);

  const place = (placement: Placement) => {
    if (shown) setDraft({ ...shown, placement: clampPlacement(placement) });
  };

  const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNotice(null);
    if (!(ACCEPTED as readonly string[]).includes(file.type)) {
      setProblem('badType');
      return;
    }
    try {
      const prepared = await prepareImage(file);
      setProblem(null);
      setDraft({ src: prepared.dataUrl, blob: prepared.blob, placement: CENTRED });
    } catch (error) {
      setProblem(error instanceof Error && error.message === 'too large' ? 'tooLarge' : 'unreadable');
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setNotice(null);
    try {
      if (draft.blob) await savePhoto('front', await toBuffer(draft.blob), draft.blob.type, draft.placement);
      else await savePhoto('front', null, 'application/octet-stream', draft.placement);
      setProblem(null);
      setDraft(null);
      await onChanged();
      setNotice('saved');
    } catch {
      setProblem('saveFailed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await removePhoto('front');
      setProblem(null);
      setDraft(null);
      await onChanged();
      setNotice('removed');
    } catch {
      setProblem('removeFailed');
    } finally {
      setBusy(false);
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!shown) return;
    drag.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!from || !shown || rect.width === 0) return;
    // Pixels to thousandths of the head's box: the preview is the box plus a margin on every side.
    const unitsPerPixel = (BOX.width + 2 * MARGIN) / rect.width;
    const dx = ((event.clientX - from.x) * unitsPerPixel * 1000) / BOX.width;
    const dy = ((event.clientY - from.y) * unitsPerPixel * 1000) / BOX.height;
    drag.current = { x: event.clientX, y: event.clientY };
    place({ ...shown.placement, offsetX: shown.placement.offsetX + dx, offsetY: shown.placement.offsetY + dy });
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = ARROWS[event.key];
    if (!step || !shown) return;
    event.preventDefault();
    place({ ...shown.placement, offsetX: shown.placement.offsetX + step[0] * KEY_STEP, offsetY: shown.placement.offsetY + step[1] * KEY_STEP });
  };

  const changed = draft !== null;
  return (
    <section aria-labelledby="gym-photo-title" className={styles.panel}>
      <div className={styles.head}>
        <h2 id="gym-photo-title" className={styles.title}>
          {p.title}
        </h2>
      </div>
      <div className={styles.body}>
        {photos.status === 'loading' && <LoadingBlock rows={3} />}
        {photos.status === 'error' && <InlineError message={p.loadFailed} onRetry={() => void photos.reload()} />}
        {photos.status !== 'loading' && photos.status !== 'error' && (
          <>
            <p className={styles.meta}>{p.intro}</p>
            {shown ? (
              <div className={photoStyles.editor}>
                <div
                  className={photoStyles.stage}
                  role="group"
                  aria-label={p.place}
                  aria-describedby="gym-photo-hint"
                  tabIndex={0}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={onKeyDown}
                >
                  <svg viewBox={VIEW} className={photoStyles.svg} role="img" aria-label={p.preview}>
                    <path d={HEAD_PATH} className={bodyStyles.cover} />
                    <path d={HEAD_PATH} className={bodyStyles.cover} transform={MIRROR} />
                    <HeadPhotoLayer url={shown.src} placement={shown.placement} />
                  </svg>
                </div>
                <p id="gym-photo-hint" className={styles.meta}>
                  {p.placeHint}
                </p>
                <label className={styles.field}>
                  <span className={styles.label}>{p.zoom}</span>
                  <input type="range" min={MIN_SCALE} max={MAX_SCALE} step={50} value={shown.placement.scale} onChange={(event) => place({ ...shown.placement, scale: Number(event.target.value) })} />
                </label>
              </div>
            ) : (
              <p className={styles.none}>{p.none}</p>
            )}
            <input ref={input} type="file" accept={ACCEPTED.join(',')} className={photoStyles.file} aria-label={shown ? p.replace : p.choose} onChange={(event) => void choose(event)} />
            {problem && (
              <p role="alert" className={styles.error}>
                {p[problem]}
              </p>
            )}
            <div className={styles.actions}>
              <button type="button" className={changed || !shown ? styles.secondary : styles.primary} disabled={busy} onClick={() => input.current?.click()}>
                {shown ? p.replace : p.choose}
              </button>
              {changed && (
                <button type="button" className={styles.primary} disabled={busy} onClick={() => void save()}>
                  {busy ? p.saving : p.save}
                </button>
              )}
              {changed && (
                <button type="button" className={styles.ghost} disabled={busy} onClick={() => setDraft(null)}>
                  {p.cancel}
                </button>
              )}
              {saved && !changed && (
                <button type="button" className={styles.ghost} disabled={busy} onClick={() => void remove()}>
                  {p.remove}
                </button>
              )}
              <span role="status" className={styles.ok}>
                {notice ? p[notice] : ''}
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default GymHeadPhoto;
