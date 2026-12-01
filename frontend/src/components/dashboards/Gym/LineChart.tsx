import React from 'react';
import { CHART_HEIGHT, CHART_PAD, CHART_WIDTH, type Chart } from '../../../services/dashboards/gymModel';
import styles from './LineChart.module.css';

export interface LineChartProps {
  readonly chart: Chart;
  /** What a screen reader hears: the chart's one-sentence summary (the data is also in a table beside it). */
  readonly label: string;
  /** A value as the axis shows it. */
  readonly format: (value: number) => string;
}

/** One line of values per workout day, drawn by hand in SVG: three ticks on the left, a dot per workout and the first and last day under the line. */
const LineChart: React.FC<LineChartProps> = ({ chart, label, format }) => {
  const first = chart.points[0];
  const last = chart.points[chart.points.length - 1];
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} className={styles.svg}>
      {chart.ticks.map((tick) => (
        <g key={`${tick.value}-${tick.y}`}>
          <line className={styles.grid} x1={CHART_PAD.left} x2={CHART_WIDTH - CHART_PAD.right} y1={tick.y} y2={tick.y} />
          <text className={styles.tick} x={CHART_PAD.left - 6} y={tick.y + 4} textAnchor="end">
            {format(tick.value)}
          </text>
        </g>
      ))}
      <path className={styles.line} d={chart.path} />
      {chart.points.map((point) => (
        <circle key={point.day} className={styles.dot} cx={point.x} cy={point.y} r={3} />
      ))}
      {first && (
        <text className={styles.tick} x={first.x} y={CHART_HEIGHT - 6} textAnchor="middle">
          {first.day.slice(5)}
        </text>
      )}
      {last && last !== first && (
        <text className={styles.tick} x={last.x} y={CHART_HEIGHT - 6} textAnchor="middle">
          {last.day.slice(5)}
        </text>
      )}
    </svg>
  );
};

export default LineChart;
