import React, { useEffect, useRef, useState } from 'react';
import { buildChart, CHART_HEIGHT, CHART_PAD, CHART_WIDTH } from '../../../services/dashboards/gymModel';
import type { SeriesPoint } from '../../../services/dashboards/gymApi';
import styles from './LineChart.module.css';

export interface LineChartProps {
  readonly series: readonly SeriesPoint[];
  /** The value of a point on the line, or null when it has none (that point is left out). */
  readonly pick: (point: SeriesPoint) => number | null;
  /** What a screen reader hears: the chart's one-sentence summary (the data is also in a table beside it). */
  readonly label: string;
  /** A value as the axis and the last point show it. */
  readonly format: (value: number) => string;
  /** A day as the axis shows it ("20 Nov"). */
  readonly dayLabel: (iso: string) => string;
}

/**
 * One line of values per workout day, drawn by hand in SVG at the width it is given (one drawing unit is one pixel, so the type is the same
 * size at any width): round numbers on the left, a dot per workout with the last one filled and named, the first and last day under the line.
 * Two points or more draw a line; fewer is left to the caller's empty state.
 */
const LineChart: React.FC<LineChartProps> = ({ series, pick, label, format, dayLabel }) => {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(CHART_WIDTH);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (next >= 160) setWidth(next);
    });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  const chart = buildChart(series, pick, width, CHART_HEIGHT);
  const first = chart.points[0];
  const last = chart.points[chart.points.length - 1];
  return (
    <div ref={box} className={styles.box}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${chart.width} ${chart.height}`} width={chart.width} height={chart.height} className={styles.svg}>
        {chart.ticks.map((tick, index) => (
          <g key={index}>
            <line className={styles.grid} x1={CHART_PAD.left} x2={chart.width - CHART_PAD.right} y1={tick.y} y2={tick.y} />
            <text className={styles.tick} x={CHART_PAD.left - 8} y={tick.y + 4} textAnchor="end">
              {format(tick.value)}
            </text>
          </g>
        ))}
        <path className={styles.line} d={chart.path} />
        {chart.points.map((point) => (
          <circle key={point.day} className={point === last ? styles.dotLast : styles.dot} cx={point.x} cy={point.y} r={point === last ? 5 : 4}>
            <title>{`${dayLabel(point.day)}: ${format(point.value)}`}</title>
          </circle>
        ))}
        {last && (
          <text className={styles.value} x={last.x} y={last.y - 12} textAnchor="end">
            {format(last.value)}
          </text>
        )}
        {first && (
          <text className={styles.tick} x={first.x} y={chart.height - 8} textAnchor="start">
            {dayLabel(first.day)}
          </text>
        )}
        {last && last !== first && (
          <text className={styles.tick} x={last.x} y={chart.height - 8} textAnchor="end">
            {dayLabel(last.day)}
          </text>
        )}
      </svg>
    </div>
  );
};

export default LineChart;
