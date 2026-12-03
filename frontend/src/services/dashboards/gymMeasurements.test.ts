import { describe, expect, it } from 'vitest';
import { emptySizes, formatSize, formatSizeChange, measurementBody, measurementSeries, parseMeasurements, parseSize, previousSize, TAPES, type Measurement } from './gymMeasurements';

// Every size here is invented.

describe('typing a size', () => {
  it('reads centimetres with at most one decimal as exact millimetres', () => {
    expect(parseSize('38.5')).toBe(385);
    expect(parseSize('38,5')).toBe(385);
    expect(parseSize('84')).toBe(840);
    expect(parseSize(' 100 ')).toBe(1000);
    expect(parseSize('10')).toBe(100);
    expect(parseSize('300')).toBe(3000);
  });

  it('leaves an empty text empty and refuses what is not a number or out of range', () => {
    expect(parseSize('  ')).toBeNull();
    expect(parseSize('wide')).toBeUndefined();
    expect(parseSize('38.55')).toBeUndefined();
    expect(parseSize('-4')).toBeUndefined();
    expect(parseSize('9.9')).toBeUndefined();
    expect(parseSize('300.1')).toBeUndefined();
  });
});

describe('showing a size', () => {
  it('formats millimetres as centimetres, dropping a zero decimal', () => {
    expect(formatSize(385)).toBe('38.5');
    expect(formatSize(840)).toBe('84');
    expect(formatSize(1005)).toBe('100.5');
    expect(formatSize(100)).toBe('10');
  });

  it('shows a signed change, and nothing when there is none or a size is missing', () => {
    expect(formatSizeChange(840, 852)).toBe('-1.2');
    expect(formatSizeChange(1010, 1005)).toBe('+0.5');
    expect(formatSizeChange(840, 840)).toBeNull();
    expect(formatSizeChange(null, 840)).toBeNull();
    expect(formatSizeChange(840, null)).toBeNull();
  });
});

describe('the answer and the request', () => {
  it('keeps the sizes it can read and drops a row with no day', () => {
    const parsed = parseMeasurements({ measurements: [{ day: '2026-11-18', neck_mm: 385, waist_mm: 'wide', chest_mm: 1010.5 }, { waist_mm: 840 }, 'x'] });
    expect(parsed).toHaveLength(1);
    expect(parsed?.[0].sizes.neckMm).toBe(385);
    expect(parsed?.[0].sizes.waistMm).toBeNull();
    expect(parsed?.[0].sizes.chestMm).toBeNull();
    expect(parseMeasurements({})).toBeNull();
    expect(TAPES).toHaveLength(13);
  });

  it('sends only the known sizes, under their wire names', () => {
    expect(measurementBody({ ...emptySizes(), neckMm: 385, leftCalfMm: 380 })).toEqual({ neck_mm: 385, left_calf_mm: 380 });
    expect(measurementBody(emptySizes())).toEqual({});
  });

  it('turns newest-first rows into an oldest-first series, and finds the size before', () => {
    const at = (day: string, waist: number | null): Measurement => ({ day, sizes: { ...emptySizes(), waistMm: waist } });
    const items = [at('2026-11-18', 840), at('2026-11-10', null), at('2026-11-01', 860)];
    expect(measurementSeries(items, 'waistMm').map((point) => [point.day, point.topWeightG])).toEqual([['2026-11-01', 860], ['2026-11-10', null], ['2026-11-18', 840]]);
    expect(previousSize(items, 'waistMm')).toEqual({ day: '2026-11-01', value: 860 });
    expect(previousSize(items, 'neckMm')).toBeNull();
  });
});
