import React, { useMemo, useRef, useState } from 'react';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { Kept } from '../../../hooks/useFinance';
import { CENTRED, clampPlacement, CUTOUT_CENTRED, MAX_SCALE, MIN_SCALE, photoUrl, removePhoto, savePhoto, type HeadPhoto, type PictureShape, type Placement } from '../../../services/dashboards/gymPhoto';
import { usePhotoSources } from '../../../hooks/usePhotoSources';
import { persistentPhotoCache } from '../../../services/dashboards/photoCache';
import InlineError from '../InlineError/InlineError';
import LoadingBlock from '../LoadingBlock/LoadingBlock';
import { BACK_VIEW, BODY_W, FRONT_VIEW } from './bodyPaths';
import HeadPhotoLayer from './HeadPhotoLayer';
import { headBox, placementBox } from './headPhoto';
import { ACCEPTED, prepareImage, toBuffer } from './photoImage';
import styles from './Gym.module.css';
import photoStyles from './HeadPhoto.module.css';

export interface GymHeadPhotoProps {
  readonly photos: Kept<HeadPhoto[]>;
  /** A picture was saved or removed: the page asks for the pictures again, and the figure shows the new one. */
  readonly onChanged: () => Promise<void>;
}

type Slot = 'front' | 'back' | 'side';

/** What is being placed: a picture (a data: address from a new file, or the saved one), its shape and where it sits in the head. */
interface Draft extends PictureShape {
  readonly src: string;
  /** The re-encoded file to upload; null when the saved picture stays and only its placement changes. */
  readonly blob: Blob | null;
  readonly placement: Placement;
}

/** A transparent pixel: what the editor shows while a saved picture is on its way from the cache. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
const MIRROR = `matrix(-1 0 0 1 ${BODY_W} 0)`;
const KEY_STEP = 25;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
// The side picture has no 2D figure of its own: it is placed against the front head's oval, as a guide.
const VIEWS = { front: FRONT_VIEW, back: BACK_VIEW, side: FRONT_VIEW } as const;
/** The stage shows the head and the shoulders under it, so the owner can judge the fit against the neck line. */
const STAGE_X = 44;
const STAGE_W = 112;
const STAGE_BOTTOM = 100;

type Problem = 'badType' | 'unreadable' | 'tooLarge' | 'saveFailed' | 'removeFailed' | null;

interface EditorProps {
  readonly slot: Slot;
  readonly saved: HeadPhoto | null;
  readonly onChanged: () => Promise<void>;
}

/** One head's editor: choose a picture, drag and zoom it, save, replace or remove it. Keyed by its slot, so switching heads starts clean. */
const SlotEditor: React.FC<EditorProps> = ({ slot, saved, onChanged }) => {
  const { t } = useDashboardLang();
  const p = t.gym.headPhoto;
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [notice, setNotice] = useState<'saved' | 'removed' | null>(null);
  const [busy, setBusy] = useState(false);

  const view = VIEWS[slot];
  const headPath = view.cover[0];
  const box = useMemo(() => headBox(headPath), [headPath]);
  // Offsets and the scale are measured against the front head's size in every view (placementBox), so one scale is one size.
  const sized = useMemo(() => placementBox(box), [box]);
  const stageTop = box.y - 14;
  const viewBox = `${STAGE_X} ${stageTop} ${STAGE_W} ${STAGE_BOTTOM - stageTop}`;

  // The saved picture comes from the shared cache (one download with the figures'), a blank pixel until it is here.
  const savedUrl = saved ? photoUrl(slot, saved.version) : null;
  const savedSources = usePhotoSources(savedUrl ? { saved: { url: savedUrl } } : null);
  const savedSrc = savedSources?.saved?.url ?? (persistentPhotoCache() ? BLANK : savedUrl);
  const shown: Draft | null = draft ?? (saved ? { src: savedSrc ?? BLANK, blob: null, placement: saved, cutout: saved.cutout, width: saved.width, height: saved.height } : null);

  const place = (placement: Placement) => {
    if (shown) setDraft({ ...shown, placement: clampPlacement(placement, shown.cutout) });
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
      setDraft({ src: prepared.dataUrl, blob: prepared.blob, placement: prepared.hasAlpha ? CUTOUT_CENTRED : CENTRED, cutout: prepared.hasAlpha, width: prepared.width, height: prepared.height });
    } catch (error) {
      setProblem(error instanceof Error && error.message === 'too large' ? 'tooLarge' : 'unreadable');
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setNotice(null);
    try {
      const shape = { cutout: draft.cutout, width: draft.width, height: draft.height };
      if (draft.blob) await savePhoto(slot, await toBuffer(draft.blob), draft.blob.type, draft.placement, shape);
      else await savePhoto(slot, null, 'application/octet-stream', draft.placement);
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
      await removePhoto(slot);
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
    // Pixels to thousandths of the head's box: the stage shows STAGE_W units across.
    const unitsPerPixel = STAGE_W / rect.width;
    const dx = ((event.clientX - from.x) * unitsPerPixel * 1000) / sized.width;
    const dy = ((event.clientY - from.y) * unitsPerPixel * 1000) / sized.height;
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
    <>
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
            <svg viewBox={viewBox} className={photoStyles.svg} role="img" aria-label={p.preview}>
              {/* The guides: the neck and shoulder line, and the head's oval, under the picture. */}
              {[false, true].map((mirrored) => (
                <g key={`guide-${mirrored}`} transform={mirrored ? MIRROR : undefined} className={photoStyles.guide}>
                  {[...view.ground, ...view.parts].map((d, index) => (
                    <path key={index} d={d} className={photoStyles.guideBody} />
                  ))}
                  <path d={headPath} className={photoStyles.oval} />
                </g>
              ))}
              <HeadPhotoLayer url={shown.src} placement={shown.placement} headPath={headPath} cutout={shown.cutout} width={shown.width} height={shown.height} />
            </svg>
          </div>
          <p id="gym-photo-hint" className={styles.meta}>
            {p.placeHint}
          </p>
          {shown.cutout && <p className={styles.meta}>{p.cutoutHint}</p>}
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
  );
};

/** The head-picture panel: for the front and for the back of the head, choose a picture (a photo, or a drawing with transparency), drag and zoom it, save, replace or remove it. The figure shows the saved pictures in its heads. */
const GymHeadPhoto: React.FC<GymHeadPhotoProps> = ({ photos, onChanged }) => {
  const { t } = useDashboardLang();
  const p = t.gym.headPhoto;
  const [slot, setSlot] = useState<Slot>('front');
  const saved = photos.value?.find((photo) => photo.slot === slot) ?? null;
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
            <div role="group" aria-label={p.slots} className={photoStyles.slots}>
              {(['front', 'back', 'side'] as const).map((id) => (
                <button key={id} type="button" className={`${photoStyles.slot} ${slot === id ? photoStyles.slotOn : ''}`} aria-pressed={slot === id} onClick={() => setSlot(id)}>
                  {id === 'front' ? p.front : id === 'back' ? p.back : p.side}
                </button>
              ))}
            </div>
            {slot === 'side' && <p className={styles.meta}>{p.sideNote}</p>}
            <SlotEditor key={slot} slot={slot} saved={saved} onChanged={onChanged} />
          </>
        )}
      </div>
    </section>
  );
};

export default GymHeadPhoto;
