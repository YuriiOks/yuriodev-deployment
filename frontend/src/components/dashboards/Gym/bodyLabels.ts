import type { MuscleId } from '../../../services/dashboards/gymApi';
import { BODY_H, BODY_W, type BodyView } from './bodyPaths';

/** How far the drawing is widened on each side to make room for the names. */
export const LABEL_MARGIN = 70;
/** The smallest distance between two names in a column, in figure units. */
const GAP = 15;

export interface BodyLabel {
  readonly muscle: MuscleId;
  readonly side: 'left' | 'right';
  /** The muscle's anchor on the figure (the side the name is on). */
  readonly ax: number;
  readonly ay: number;
  /** Where the name sits vertically, once the names of its column are kept apart. */
  readonly ly: number;
}

/** One name per muscle of a view, in two columns (left and right of the figure), each at the height of its muscle and pushed apart where they would touch. Pure, so it is testable without a browser. */
export function layoutLabels(view: BodyView): BodyLabel[] {
  const seen = new Set<MuscleId>();
  const anchors: { muscle: MuscleId; x: number; y: number }[] = [];
  for (const shape of view.shapes) {
    if (seen.has(shape.muscle)) continue;
    seen.add(shape.muscle);
    anchors.push({ muscle: shape.muscle, x: shape.x, y: shape.y });
  }
  anchors.sort((a, b) => a.y - b.y);
  const columns: Record<'left' | 'right', { muscle: MuscleId; ax: number; ay: number; ly: number }[]> = { left: [], right: [] };
  // Alternate down the figure so both columns stay about as full; a muscle on the right takes its mirrored anchor.
  anchors.forEach((anchor, index) => {
    const side = index % 2 === 0 ? 'left' : 'right';
    columns[side].push({ muscle: anchor.muscle, ax: side === 'left' ? anchor.x : BODY_W - anchor.x, ay: anchor.y, ly: anchor.y });
  });
  for (const column of Object.values(columns)) {
    for (let i = 1; i < column.length; i += 1) column[i].ly = Math.max(column[i].ly, column[i - 1].ly + GAP);
    const last = column.length - 1;
    if (last >= 0 && column[last].ly > BODY_H - GAP / 2) {
      column[last].ly = BODY_H - GAP / 2;
      for (let i = last - 1; i >= 0; i -= 1) column[i].ly = Math.min(column[i].ly, column[i + 1].ly - GAP);
    }
  }
  return [...columns.left.map((c) => ({ ...c, side: 'left' as const })), ...columns.right.map((c) => ({ ...c, side: 'right' as const }))];
}
