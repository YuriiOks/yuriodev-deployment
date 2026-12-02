import { describe, expect, it } from 'vitest';
import { formatKg, parseKg } from './gymWeight';

describe('parseKg', () => {
  it('turns typed kilograms into exact grams', () => {
    expect(parseKg('17.5')).toBe(17500);
    expect(parseKg('17,5')).toBe(17500);
    expect(parseKg('1,25')).toBe(1250);
    expect(parseKg('0.1')).toBe(100);
    expect(parseKg('0.3')).toBe(300);
    expect(parseKg('10')).toBe(10000);
    expect(parseKg(' 2.005 ')).toBe(2005);
  });

  it('knows that zero is a weight', () => {
    expect(parseKg('0')).toBe(0);
    expect(parseKg('0.0')).toBe(0);
  });

  it('refuses what is not a weight', () => {
    for (const bad of ['', ' ', '-1', 'abc', '1.2345', '1..2', '.5', '5.', '1e3', '1 000', '1000.001', '99999999']) {
      expect(parseKg(bad), bad).toBeNull();
    }
  });

  it('accepts the heaviest weight the server takes', () => {
    expect(parseKg('1000')).toBe(1_000_000);
  });
});

describe('formatKg', () => {
  it('drops trailing zeros', () => {
    expect(formatKg(17500)).toBe('17.5');
    expect(formatKg(10000)).toBe('10');
    expect(formatKg(1250)).toBe('1.25');
    expect(formatKg(0)).toBe('0');
    expect(formatKg(100)).toBe('0.1');
  });

  it('never rounds a third decimal away', () => {
    expect(formatKg(1255)).toBe('1.255');
    expect(formatKg(5)).toBe('0.005');
  });

  it('round-trips with parseKg', () => {
    for (const grams of [0, 5, 250, 1250, 17500, 99990]) expect(parseKg(formatKg(grams))).toBe(grams);
  });
});
