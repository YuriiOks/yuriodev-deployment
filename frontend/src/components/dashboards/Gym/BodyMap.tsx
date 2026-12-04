import React, { useMemo, useRef, useState } from 'react';
import { GROUP_OF, type MuscleGroup, type MuscleId } from '../../../services/dashboards/gymApi';
import type { HeatLevel, HeatMode } from '../../../services/dashboards/gymModel';
import { layoutLabels, LABEL_MARGIN } from './bodyLabels';
import type { PictureShape, Placement } from '../../../services/dashboards/gymPhoto';
import HeadPhotoLayer from './HeadPhotoLayer';
import { BACK_VIEW, BODY_H, BODY_W, FRONT_VIEW, type BodyView } from './bodyPaths';
import styles from './Body.module.css';

export type MapView = 'both' | 'front' | 'back';

/** The owner's picture for a figure's head (a photo clipped to the head, or a cut-out that replaces it). */
export interface HeadPhotoView extends PictureShape {
  readonly url: string;
  readonly placement: Placement;
}

export type HeadPhotos = Readonly<Partial<Record<'front' | 'back', HeadPhotoView>>>;

export interface BodyMapProps {
  readonly levels: Readonly<Record<MuscleId, HeatLevel>>;
  readonly mode: HeatMode;
  readonly selected: MuscleId | null;
  /** The muscle under the pointer or on the keyboard's focus (also set from the list beside the map). */
  readonly hovered: MuscleId | null;
  readonly onHover: (muscle: MuscleId | null) => void;
  readonly onSelect: (muscle: MuscleId) => void;
  /** The words of a muscle's tip: its name and its figure. */
  readonly tip: (muscle: MuscleId) => string;
  /** A muscle's name, for the labels. */
  readonly name: (muscle: MuscleId) => string;
  readonly frontLabel: string;
  readonly backLabel: string;
  readonly view: MapView;
  /** 1 is the whole figure; more zooms in (each figure pans on its own by dragging). */
  readonly zoom: number;
  readonly onZoom: (zoom: number) => void;
  /** Names on the figure with a leader line each (only at zoom 1). */
  readonly labels: boolean;
  /** Muscles outside this group are dimmed. */
  readonly group: MuscleGroup | null;
  /** The pictures drawn in the heads of the front and the back figure; a view without one keeps the drawn head. */
  readonly headPhotos?: HeadPhotos | null;
  /** The views whose head picture is not known or not here yet: their head is left as a faint outline, never the plain drawn head, so the
   *  figure does not flash a blank head before the picture arrives. */
  readonly headWaiting?: Readonly<Partial<Record<'front' | 'back', boolean>>>;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

const MIRROR = `matrix(-1 0 0 1 ${BODY_W} 0)`;

interface ViewProps extends BodyMapProps {
  readonly id: 'front' | 'back';
  readonly data: BodyView;
  readonly caption: string;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** One figure: the silhouette, the muscles on it (each part twice, the second mirrored, all of one muscle sharing its id), the fibre lines over them. Hidden from assistive technology: the list beside the map says the same in words. */
const Figure: React.FC<ViewProps> = ({ id, data, caption, levels, selected, hovered, onHover, onSelect, tip, name, zoom, onZoom, labels, group, headPhotos, headWaiting }) => {
  const [centre, setCentre] = useState({ x: BODY_W / 2, y: BODY_H / 2 });
  const drag = useRef({ down: false, moved: 0 });
  const showLabels = labels && zoom === 1;
  const margin = showLabels ? LABEL_MARGIN : 0;
  const vbW = (BODY_W + 2 * margin) / zoom;
  const vbH = BODY_H / zoom;
  const vbX = showLabels ? -margin : clamp(centre.x - vbW / 2, 0, BODY_W - vbW);
  const vbY = showLabels ? 0 : clamp(centre.y - vbH / 2, 0, BODY_H - vbH);
  const laid = useMemo(() => (showLabels ? layoutLabels(data) : []), [showLabels, data]);

  // The selected muscle, then the one under the pointer, are drawn last so their outlines are not cut by neighbours.
  const rank = (muscle: MuscleId): number => (muscle === selected ? 2 : muscle === hovered ? 1 : 0);
  const ordered = [...data.shapes].sort((a, b) => rank(a.muscle) - rank(b.muscle));
  const tipped = data.shapes.find((shape) => shape.muscle === hovered) ?? null;
  const dimmed = (muscle: MuscleId): boolean => group !== null && GROUP_OF[muscle] !== group;

  const sides = [false, true] as const;
  const headPhoto = headPhotos?.[id] ?? null;
  // A cut-out replaces the drawn head: its outline, fill and ears are not painted.
  const cutout = headPhoto?.cutout === true;
  // While the picture is on its way the head is only a faint outline (no plain head that then turns into a face).
  const waiting = headPhoto === null && headWaiting?.[id] === true;
  const edge = [...data.ground, ...data.parts, ...(cutout || waiting ? [] : data.cover)];

  const onPointerDown = () => {
    drag.current = { down: true, moved: 0 };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current.down || zoom === 1 || event.buttons !== 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    drag.current.moved += Math.abs(event.movementX) + Math.abs(event.movementY);
    setCentre((c) => ({ x: c.x - (event.movementX * vbW) / rect.width, y: c.y - (event.movementY * vbH) / rect.height }));
  };
  const endDrag = () => {
    drag.current.down = false;
  };
  // A drag must not choose the muscle it ended on.
  const onClickCapture = (event: React.MouseEvent) => {
    if (drag.current.moved > 4) {
      event.stopPropagation();
      drag.current.moved = 0;
    }
  };
  const onWheel = (event: React.WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    onZoom(clamp(zoom + (event.deltaY < 0 ? 0.5 : -0.5), MIN_ZOOM, MAX_ZOOM));
  };

  const pct = (value: number, from: number, size: number): string => `${(((value - from) / size) * 100).toFixed(2)}%`;
  const tipX = tipped ? tipped.x : 0;
  const tipVisible = tipped !== null && tipX >= vbX && tipX <= vbX + vbW && tipped.y >= vbY && tipped.y <= vbY + vbH;

  return (
    <div className={styles.view} data-view={id}>
      <div
        className={styles.stage}
        data-zoomed={zoom > 1}
        style={{ aspectRatio: `${vbW} / ${vbH}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={onClickCapture}
        onWheel={onWheel}
      >
        <svg viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`} className={styles.svg} aria-hidden="true" focusable="false">
          {/* One layer at a time over both sides (the outline, then the ground, then the neutral parts), so one side's ground never covers the other side's parts. */}
          {(
            [
              ['edge', edge, styles.edge],
              ['ground', data.ground, styles.ground],
              ['part', data.parts, styles.part],
            ] as const
          ).map(([layer, paths, className]) =>
            sides.map((mirrored) => (
              <g key={`${layer}-${mirrored}`} transform={mirrored ? MIRROR : undefined}>
                {paths.map((d, index) => (
                  <path key={`${layer}-${index}`} d={d} className={className} />
                ))}
              </g>
            )),
          )}
          {ordered.flatMap((shape, index) =>
            sides.map((mirrored) => (
              <g key={`${shape.muscle}-${index}-${mirrored}`} transform={mirrored ? MIRROR : undefined} data-dim={dimmed(shape.muscle)}>
                <path
                  d={shape.d}
                  className={styles.muscle}
                  data-muscle={shape.muscle}
                  data-level={levels[shape.muscle]}
                  data-selected={shape.muscle === selected}
                  data-hot={shape.muscle === hovered}
                  onPointerEnter={() => onHover(shape.muscle)}
                  onPointerLeave={() => onHover(null)}
                  onClick={() => onSelect(shape.muscle)}
                />
                {shape.fibres !== '' && <path d={shape.fibres} className={styles.fibre} />}
              </g>
            )),
          )}
          {/* The head and ears are painted above every muscle, so no neck muscle can ever overlap the face. */}
          {!cutout &&
            sides.map((mirrored) => (
              <g key={`cover-${mirrored}`} transform={mirrored ? MIRROR : undefined} data-layer="cover" data-waiting={waiting || undefined}>
                {data.cover.map((d, index) => (
                  <path key={`cover-${index}`} d={d} className={waiting ? styles.coverWaiting : styles.cover} />
                ))}
              </g>
            ))}
          {headPhoto && <HeadPhotoLayer url={headPhoto.url} placement={headPhoto.placement} headPath={data.cover[0]} cutout={headPhoto.cutout} width={headPhoto.width} height={headPhoto.height} />}
          {sides.map((mirrored) => (
            <g key={`marks-${mirrored}`} transform={mirrored ? MIRROR : undefined}>
              {data.marks.map((d, index) => (
                <path key={`mark-${index}`} d={d} className={styles.line} />
              ))}
            </g>
          ))}
          {laid.map((label) => (
            <g key={`lead-${label.muscle}`} data-dim={dimmed(label.muscle)} data-hot={label.muscle === hovered} className={styles.leader}>
              <line x1={label.side === 'left' ? -4 : BODY_W + 4} y1={label.ly} x2={label.ax} y2={label.ay} />
              <circle cx={label.ax} cy={label.ay} r={1.6} />
            </g>
          ))}
        </svg>
        {laid.map((label) => (
          <span
            key={`name-${label.muscle}`}
            className={styles.label}
            data-side={label.side}
            data-dim={dimmed(label.muscle)}
            data-hot={label.muscle === hovered}
            aria-hidden="true"
            style={{ left: pct(label.side === 'left' ? -6 : BODY_W + 6, vbX, vbW), top: pct(label.ly, vbY, vbH) }}
            onPointerEnter={() => onHover(label.muscle)}
            onPointerLeave={() => onHover(null)}
            onClick={() => onSelect(label.muscle)}
          >
            {name(label.muscle)}
          </span>
        ))}
        {tipped && tipVisible && (
          <span className={styles.tip} aria-hidden="true" style={{ left: pct(tipX, vbX, vbW), top: pct(tipped.y, vbY, vbH) }}>
            {tip(tipped.muscle)}
          </span>
        )}
      </div>
      <span className={styles.caption}>{caption}</span>
    </div>
  );
};

/** Front and back of a neutral figure, every muscle drawn as its visible parts (left and right apart, one id), coloured by its level on the scale of `mode`. */
const BodyMap: React.FC<BodyMapProps> = (props) => (
  <div className={styles.figures} data-mode={props.mode} data-view={props.view}>
    {props.view !== 'back' && <Figure {...props} id="front" data={FRONT_VIEW} caption={props.frontLabel} />}
    {props.view !== 'front' && <Figure {...props} id="back" data={BACK_VIEW} caption={props.backLabel} />}
  </div>
);

export default BodyMap;
