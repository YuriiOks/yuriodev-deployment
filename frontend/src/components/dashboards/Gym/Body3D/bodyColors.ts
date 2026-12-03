import type { HeatMode } from '../../../../services/dashboards/gymModel';

// The 3D figure's colours. They are the 2D map's: the load scale (--heat-1..5, the space's accent mixed into its
// surface per theme), the recovery scale (--dash-heat-rec-*), the neutral of an untrained muscle (--dash-heat-none),
// the accent for the selection and the text colour for the hover. The page's CSS resolves them (color-mix, var, the
// theme and the space), so the 3D view reads the COMPUTED values through a probe element and re-reads them when the
// theme or the space changes. Nothing here is a colour literal.

/** Red, green and blue, 0 to 255. */
export type Rgb = readonly [number, number, number];

const clamp255 = (n: number): number => Math.min(255, Math.max(0, n));

/** Reads what getComputedStyle gives for a colour: `rgb()`/`rgba()` (comma or space form), `color(srgb ...)` (what a resolved color-mix serialises as) and `#rgb`/`#rrggbb`. Null for anything else. */
export function parseCssColor(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return [parseInt(digits.slice(0, 2), 16), parseInt(digits.slice(2, 4), 16), parseInt(digits.slice(4, 6), 16)];
  }
  const parts = (body: string): string[] => body.replace(/\/.*$/, '').split(/[\s,]+/).filter((part) => part !== '');
  const rgb = /^rgba?\(([^)]*)\)$/.exec(text);
  if (rgb) {
    const nums = parts(rgb[1]).map((part) => (part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part)));
    return nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite) ? [clamp255(nums[0]), clamp255(nums[1]), clamp255(nums[2])] : null;
  }
  const srgb = /^color\(\s*srgb\s+([^)]*)\)$/.exec(text);
  if (srgb) {
    const nums = parts(srgb[1]).map((part) => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part)));
    return nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite) ? [clamp255(nums[0] * 255), clamp255(nums[1] * 255), clamp255(nums[2] * 255)] : null;
  }
  return null;
}

/** Every colour the figure needs, resolved. */
export interface BodyPalette {
  /** An untrained muscle (level 0). */
  readonly none: Rgb;
  /** The load scale, level 1 to 5 at index 0 to 4. */
  readonly heat: readonly Rgb[];
  /** The recovery scale, stalest first, level 1 to 5 at index 0 to 4. */
  readonly rec: readonly Rgb[];
  /** Selection. */
  readonly accent: Rgb;
  /** Hover (the text colour). */
  readonly ink: Rgb;
  /** Muscles that carry no id. */
  readonly neutral: Rgb;
  /** The skeleton. */
  readonly bone: Rgb;
}

/** The CSS each palette entry is read from. Evaluated on the element that carries the theme and the space (the map's panel), so the page's own tokens decide. */
export const PALETTE_SOURCES = {
  none: 'var(--dash-heat-none)',
  heat: ['var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)', 'var(--heat-5)'],
  rec: ['var(--dash-heat-rec-1)', 'var(--dash-heat-rec-2)', 'var(--dash-heat-rec-3)', 'var(--dash-heat-rec-4)', 'var(--dash-heat-rec-5)'],
  accent: 'var(--dash-accent)',
  ink: 'var(--dash-t1)',
  neutral: 'color-mix(in srgb, var(--dash-heat-dash) 80%, var(--dash-surface))',
  bone: 'color-mix(in srgb, var(--dash-heat-dash) 48%, var(--dash-surface))',
} as const;

/** Resolves one CSS colour through a probe element's computed colour; null when the browser gave something unreadable. */
function resolve(root: HTMLElement, css: string): Rgb | null {
  const probe = document.createElement('span');
  probe.style.color = css;
  probe.style.display = 'none';
  root.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  root.removeChild(probe);
  return parseCssColor(computed);
}

/** Reads the palette from the page's computed styles; null if any token cannot be read (the caller keeps the last palette). */
export function readBodyPalette(root: HTMLElement): BodyPalette | null {
  const one = (css: string) => resolve(root, css);
  const many = (list: readonly string[]): Rgb[] | null => {
    const out = list.map(one);
    return out.every((c): c is Rgb => c !== null) ? out : null;
  };
  const none = one(PALETTE_SOURCES.none);
  const heat = many(PALETTE_SOURCES.heat);
  const rec = many(PALETTE_SOURCES.rec);
  const accent = one(PALETTE_SOURCES.accent);
  const ink = one(PALETTE_SOURCES.ink);
  const neutral = one(PALETTE_SOURCES.neutral);
  const bone = one(PALETTE_SOURCES.bone);
  if (!none || !heat || !rec || !accent || !ink || !neutral || !bone) return null;
  return { none, heat, rec, accent, ink, neutral, bone };
}

/** The scale colour of a level (0 is untrained). */
export function levelColor(palette: BodyPalette, mode: HeatMode, level: number): Rgb {
  if (level < 1) return palette.none;
  const scale = mode === 'load' ? palette.heat : palette.rec;
  return scale[Math.min(scale.length, Math.round(level)) - 1];
}

/** How one muscle's material looks. */
export interface MuscleLook {
  readonly color: Rgb;
  readonly emissive: Rgb;
  /** 0 is no glow. */
  readonly glow: number;
}

const BLACK: Rgb = [0, 0, 0];

/** Colour by level, lifted by a glow in the text colour on hover and in the accent on selection (the accent wins when both). */
export function muscleLook(palette: BodyPalette, mode: HeatMode, level: number, state: { readonly selected: boolean; readonly hovered: boolean }): MuscleLook {
  const color = levelColor(palette, mode, level);
  if (state.selected) return { color, emissive: palette.accent, glow: state.hovered ? 0.78 : 0.62 };
  if (state.hovered) return { color, emissive: palette.ink, glow: 0.3 };
  return { color, emissive: BLACK, glow: 0 };
}

/** Mixes `color` toward `toward` by `amount` (0 keeps it, 1 is `toward`), in sRGB. */
export function fadeColor(color: Rgb, toward: Rgb, amount: number): Rgb {
  const k = Math.min(1, Math.max(0, amount));
  return [color[0] + (toward[0] - color[0]) * k, color[1] + (toward[1] - color[1]) * k, color[2] + (toward[2] - color[2]) * k];
}

/** How far a muscle outside the chosen group fades into the neutral body. */
export const DIM_AMOUNT = 0.78;
