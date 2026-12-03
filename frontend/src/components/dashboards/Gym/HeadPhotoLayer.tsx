import React, { useId } from 'react';
import { frameRect, type Placement } from '../../../services/dashboards/gymPhoto';
import { BODY_W } from './bodyPaths';
import { HEAD_PATH, headBox } from './headPhoto';
import styles from './Body.module.css';

export interface HeadPhotoLayerProps {
  /** The picture's address: the saved photo, or a data: address while one is being placed. */
  readonly url: string;
  readonly placement: Placement;
}

const MIRROR = `matrix(-1 0 0 1 ${BODY_W} 0)`;
const BOX = headBox();

/**
 * The photo of the front figure's head, to be placed inside the figure's svg: the picture fills a frame (the head's box times the scale, moved
 * by the offset) and is clipped to the head's outline (both halves), then the outline is drawn again over it so the head keeps its contour.
 * It takes no pointer: hover and selection pass through to the muscles around it.
 */
const HeadPhotoLayer: React.FC<HeadPhotoLayerProps> = ({ url, placement }) => {
  const id = useId().replace(/:/g, '');
  const frame = frameRect(BOX, placement);
  return (
    <g data-layer="photo" pointerEvents="none" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={HEAD_PATH} />
          <path d={HEAD_PATH} transform={MIRROR} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <image href={url} x={frame.x} y={frame.y} width={frame.width} height={frame.height} preserveAspectRatio="xMidYMid slice" />
      </g>
      <path d={HEAD_PATH} className={styles.headRim} />
      <path d={HEAD_PATH} className={styles.headRim} transform={MIRROR} />
    </g>
  );
};

export default HeadPhotoLayer;
