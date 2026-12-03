import React, { useId, useMemo } from 'react';
import { frameRect, type PictureShape, type Placement } from '../../../services/dashboards/gymPhoto';
import { BODY_W } from './bodyPaths';
import { headBox, placementBox } from './headPhoto';
import styles from './Body.module.css';

export interface HeadPhotoLayerProps extends PictureShape {
  /** The picture's address: the saved picture, or a data: address while one is being placed. */
  readonly url: string;
  readonly placement: Placement;
  /** The head of this view (the right-hand half as seen, like every path of the figure). */
  readonly headPath: string;
}

const MIRROR = `matrix(-1 0 0 1 ${BODY_W} 0)`;

/**
 * The picture of a figure's head, to be placed inside the figure's svg. A photo fills a frame (the head's box times the scale, moved by the
 * offset), is clipped to the head's outline (both halves) and has the outline drawn again over it, so the head keeps its contour. A cut-out
 * (a picture with transparency) is not clipped and has no outline: it replaces the drawn head, which the figure then does not paint, and may
 * reach past it. It takes no pointer either way: hover and selection pass through to the muscles around it.
 */
const HeadPhotoLayer: React.FC<HeadPhotoLayerProps> = ({ url, placement, headPath, cutout, width, height }) => {
  const id = useId().replace(/:/g, '');
  const box = useMemo(() => placementBox(headBox(headPath)), [headPath]);
  const frame = frameRect(box, placement, { cutout, width, height });
  if (cutout) {
    return (
      <g data-layer="photo" data-cutout="true" pointerEvents="none" aria-hidden="true">
        <image href={url} x={frame.x} y={frame.y} width={frame.width} height={frame.height} preserveAspectRatio="none" />
      </g>
    );
  }
  return (
    <g data-layer="photo" pointerEvents="none" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={headPath} />
          <path d={headPath} transform={MIRROR} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <image href={url} x={frame.x} y={frame.y} width={frame.width} height={frame.height} preserveAspectRatio="xMidYMid slice" />
      </g>
      <path d={headPath} className={styles.headRim} />
      <path d={headPath} className={styles.headRim} transform={MIRROR} />
    </g>
  );
};

export default HeadPhotoLayer;
