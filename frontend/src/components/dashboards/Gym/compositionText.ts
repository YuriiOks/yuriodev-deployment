import { figureOf, formatFigure, type FigureKey } from '../../../services/dashboards/gymComposition';
import type { GymStrings } from '../../../services/dashboards/gymStrings';

type Units = GymStrings['composition']['units'];

/** The unit word beside a figure's label ("kg", "%", "kcal"), or '' when the figure has none (an index or a ratio). */
export function unitText(key: FigureKey, units: Units): string {
  switch (key) {
    case 'bmrKcal':
      return units.kcal;
    case 'metabolicAge':
      return units.years;
    case 'score':
      return units.points;
    default:
      break;
  }
  const { unit } = figureOf(key);
  return unit === 'kg' ? units.kg : unit === 'pct' ? units.pct : '';
}

/** A figure as shown: "81.2 kg", "22.4%", "7.60", "1790 kcal". */
export function showFigure(value: number, key: FigureKey, units: Units): string {
  const text = formatFigure(value, key);
  const unit = unitText(key, units);
  if (unit === '') return text;
  return figureOf(key).unit === 'pct' ? `${text}${unit}` : `${text} ${unit}`;
}

/** The change beside a figure: the signed difference with its unit, "+0.4 kg", "-1.2%". */
export function showChange(delta: string, key: FigureKey, units: Units): string {
  const { unit } = figureOf(key);
  if (unit === 'pct') return `${delta}${units.pct}`;
  if (unit === 'kg') return `${delta} ${units.kg}`;
  return delta;
}
