/** Display-list colours: a theme token or `#rrggbbaa` (`#rrggbb` is opaque), plus opacity. */

/** Straight (unpremultiplied) RGBA, each 0–255. */
export type Rgba = readonly [number, number, number, number];

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function parseHexColor(hex: string): Rgba | undefined {
  if (!HEX.test(hex)) return undefined;
  const byte = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return [byte(1), byte(3), byte(5), hex.length === 9 ? byte(7) : 255];
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

/**
 * The colour to paint: tokens are looked up in `palette` (token → hex), literals are parsed,
 * and `opacity` (default 1) multiplies the alpha. Undefined for an unknown token or bad hex.
 */
export function resolveColor(
  color: string,
  palette: Readonly<Record<string, string>>,
  opacity = 1,
): Rgba | undefined {
  const rgba = parseHexColor(color.startsWith('#') ? color : (palette[color] ?? ''));
  if (rgba === undefined) return undefined;
  return [rgba[0], rgba[1], rgba[2], Math.round(rgba[3] * clamp01(opacity))];
}
