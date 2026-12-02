/*
 * Weights are whole grams on the wire (17.5 kg is 17500). The conversion from what is typed is exact: the text is split at the
 * decimal separator and read as integers, never through a float.
 */

/** The most the server takes for one set (1 000 kg), in grams. */
export const MAX_WEIGHT_G = 1_000_000;

/** Grams from typed kilograms ("17.5", "1,25", "0"), or null when the text is not a number of at most three decimals (or is empty, negative or too heavy). */
export function parseKg(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(3, '0'));
  const grams = whole * 1000 + fraction;
  return grams > MAX_WEIGHT_G ? null : grams;
}

/** Kilograms from grams: at most two decimals for the usual weights, a third only when the grams need it, trailing zeros dropped ("17.5", "10", "1.25"). */
export function formatKg(grams: number): string {
  const sign = grams < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(grams) / 1000);
  const rest = String(Math.abs(grams) % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${whole}${rest ? `.${rest}` : ''}`;
}
