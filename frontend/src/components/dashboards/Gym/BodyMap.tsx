import React from 'react';
import type { MuscleId } from '../../../services/dashboards/gymApi';
import type { HeatLevel, HeatMode } from '../../../services/dashboards/gymModel';
import { BACK_VIEW, BODY_VIEWBOX, FRONT_VIEW, type BodyView } from './bodyPaths';
import styles from './Body.module.css';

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
  readonly frontLabel: string;
  readonly backLabel: string;
}

const VIEW_W = 110;
const VIEW_H = 208;
const VIEW_X = -5;

interface ViewProps extends BodyMapProps {
  readonly id: 'front' | 'back';
  readonly view: BodyView;
  readonly caption: string;
}

/** One figure: the silhouette (a stroke round every outline, so the gaps between muscles are filled), the muscles on it, the abs lines over them. Hidden from assistive technology: the list beside the map says the same in words. */
const Figure: React.FC<ViewProps> = ({ id, view, caption, levels, selected, hovered, onHover, onSelect, tip }) => {
  // The selected muscle is drawn last, so its outline is not cut by its neighbours.
  const ordered = [...view.shapes].sort((a, b) => Number(a.muscle === selected) - Number(b.muscle === selected));
  const tipped = view.shapes.find((shape) => shape.muscle === hovered) ?? null;
  const outlines = [...view.parts, ...view.shapes.map((shape) => shape.d)];
  return (
    <div className={styles.view} data-view={id}>
      <svg viewBox={BODY_VIEWBOX} className={styles.svg} aria-hidden="true" focusable="false">
        {/* The whole body's outline, then the dark ground that shows between the muscles, then the parts that carry no data. */}
        {outlines.map((d, index) => (
          <path key={`edge-${index}`} d={d} className={styles.edge} />
        ))}
        {outlines.map((d, index) => (
          <path key={`ground-${index}`} d={d} className={styles.ground} />
        ))}
        {view.parts.map((d, index) => (
          <path key={`part-${index}`} d={d} className={styles.part} />
        ))}
        {ordered.map((shape) => (
          <path
            key={shape.muscle}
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
        ))}
        {view.details.map((d, index) => (
          <path key={`line-${index}`} d={d} className={styles.line} />
        ))}
      </svg>
      {tipped && (
        <span
          className={styles.tip}
          aria-hidden="true"
          style={{ left: `${(((tipped.x - VIEW_X) / VIEW_W) * 100).toFixed(1)}%`, top: `${((tipped.y / VIEW_H) * 100).toFixed(1)}%` }}
        >
          {tip(tipped.muscle)}
        </span>
      )}
      <span className={styles.caption}>{caption}</span>
    </div>
  );
};

/** Front and back of a neutral figure, every muscle one region (left and right together), coloured by its level on the scale of `mode`. */
const BodyMap: React.FC<BodyMapProps> = (props) => (
  <div className={styles.figures} data-mode={props.mode}>
    <Figure {...props} id="front" view={FRONT_VIEW} caption={props.frontLabel} />
    <Figure {...props} id="back" view={BACK_VIEW} caption={props.backLabel} />
  </div>
);

export default BodyMap;
