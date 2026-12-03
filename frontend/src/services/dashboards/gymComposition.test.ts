import { describe, expect, it } from 'vitest';
import { compositionBody, compositionSeries, emptyValues, FIGURES, formatChange, formatFigure, latestPerDay, parseCompositions, parseFigure, type Composition } from './gymComposition';

// Every figure here is invented.

describe('typing a figure', () => {
  it('reads kilograms, a share and a ratio as exact integers', () => {
    expect(parseFigure('81.2', 'weightG')).toBe(81200);
    expect(parseFigure('81,25', 'weightG')).toBe(81250);
    expect(parseFigure('22.4', 'fatPm')).toBe(224);
    expect(parseFigure('22', 'fatPm')).toBe(220);
    expect(parseFigure('7.6', 'smiX100')).toBe(760);
    expect(parseFigure('0.86', 'whrX100')).toBe(86);
    expect(parseFigure('8', 'visceralFat')).toBe(8);
    expect(parseFigure('1790', 'bmrKcal')).toBe(1790);
  });

  it('leaves an empty text empty and refuses what is not a number or out of range', () => {
    expect(parseFigure('  ', 'fatPm')).toBeNull();
    expect(parseFigure('abc', 'fatPm')).toBeUndefined();
    expect(parseFigure('22.45', 'fatPm')).toBeUndefined();
    expect(parseFigure('8.5', 'visceralFat')).toBeUndefined();
    expect(parseFigure('-1', 'fatMassG')).toBeUndefined();
    expect(parseFigure('19.9', 'weightG')).toBeUndefined();
    expect(parseFigure('501', 'weightG')).toBeUndefined();
    expect(parseFigure('100.1', 'fatPm')).toBeUndefined();
    expect(parseFigure('0', 'metabolicAge')).toBeUndefined();
  });
});

describe('showing a figure', () => {
  it('formats from the integer: kilograms drop trailing zeros, a share keeps one decimal, a ratio two', () => {
    expect(formatFigure(81200, 'weightG')).toBe('81.2');
    expect(formatFigure(81000, 'weightG')).toBe('81');
    expect(formatFigure(81250, 'weightG')).toBe('81.25');
    expect(formatFigure(220, 'fatPm')).toBe('22.0');
    expect(formatFigure(760, 'smiX100')).toBe('7.60');
    expect(formatFigure(86, 'whrX100')).toBe('0.86');
    expect(formatFigure(8, 'visceralFat')).toBe('8');
  });

  it('gives the signed change, and nothing when it is zero or a figure is missing', () => {
    expect(formatChange(81200, 80800, 'weightG')).toBe('+0.4');
    expect(formatChange(79500, 80800, 'weightG')).toBe('-1.3');
    expect(formatChange(224, 230, 'fatPm')).toBe('-0.6');
    expect(formatChange(224, 224, 'fatPm')).toBeNull();
    expect(formatChange(224, null, 'fatPm')).toBeNull();
    expect(formatChange(null, 224, 'fatPm')).toBeNull();
  });

  it('round-trips a typed figure through the integer', () => {
    for (const figure of FIGURES) {
      const value = Math.min(figure.max, Math.max(figure.min, 123));
      expect(parseFigure(formatFigure(value, figure.key), figure.key)).toBe(value);
    }
  });
});

describe('the answer and the request', () => {
  it('keeps the figures it can read and drops a row with no day', () => {
    const parsed = parseCompositions({ measurements: [{ day: '2026-11-20', time: '07:45', weight_g: 81200, fat_pm: 224, score: 'high', left_arm_fat_g: 1500 }, { time: '08:00' }, 'x'] });
    expect(parsed).toHaveLength(1);
    expect(parsed?.[0].day).toBe('2026-11-20');
    expect(parsed?.[0].time).toBe('07:45');
    expect(parsed?.[0].values.weightG).toBe(81200);
    expect(parsed?.[0].values.score).toBeNull();
    expect(parsed?.[0].values.leftArmFatG).toBe(1500);
    expect(parseCompositions({})).toBeNull();
  });

  it('sends only the known figures, under their wire names', () => {
    const values = { ...emptyValues(), weightG: 81200, fatPm: 224, trunkMuscleG: 28400 };
    expect(compositionBody(values)).toEqual({ source: 'manual', weight_g: 81200, fat_pm: 224, trunk_muscle_g: 28400 });
    expect(compositionBody(emptyValues(), 'import')).toEqual({ source: 'import' });
  });

  it('shows the latest measurement of each day and keeps the order', () => {
    const at = (day: string, time: string): Composition => ({ day, time, source: 'manual', values: emptyValues() });
    const items = [at('2026-11-20', '21:00'), at('2026-11-20', '07:45'), at('2026-11-18', '08:00')];
    expect(latestPerDay(items).map((item) => `${item.day} ${item.time}`)).toEqual(['2026-11-20 21:00', '2026-11-18 08:00']);
    expect(latestPerDay([])).toEqual([]);
  });

  it('turns newest-first measurements into an oldest-first series of one figure', () => {
    const at = (day: string, fat: number | null): Composition => ({ day, time: '07:45', source: 'manual', values: { ...emptyValues(), fatPm: fat } });
    const series = compositionSeries([at('2026-11-20', 224), at('2026-11-10', null), at('2026-11-01', 230)], 'fatPm');
    expect(series.map((point) => [point.day, point.topWeightG])).toEqual([['2026-11-01', 230], ['2026-11-10', null], ['2026-11-20', 224]]);
  });
});
