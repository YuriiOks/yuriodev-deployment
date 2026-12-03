import { type Box } from '../../../services/dashboards/gymPhoto';
import { BODY_W, FRONT_VIEW } from './bodyPaths';

/** The head of the front figure: the first path of its cover layer (the right-hand half as seen; the other half is its mirror). */
export const HEAD_PATH: string = FRONT_VIEW.cover[0];

/** The box round the whole head (both halves), from the numbers of its path: the control points of a curve only ever overshoot it a little. */
export function headBox(path: string = HEAD_PATH): Box {
  const numbers = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const xs = numbers.filter((_, index) => index % 2 === 0);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  const left = Math.min(...xs);
  const right = BODY_W - left;
  const top = Math.min(...ys);
  return { x: left, y: top, width: right - left, height: Math.max(...ys) - top };
}
