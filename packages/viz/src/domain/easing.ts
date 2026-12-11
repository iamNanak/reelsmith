import {
  easeBackOut,
  easeCubicIn,
  easeCubicOut,
  easeLinear,
  easeQuadInOut,
  easeQuadOut,
} from 'd3-ease';

/** CSS-style cubic-bezier control points: [x1, y1, x2, y2], x1 and x2 in 0..1. */
export type Bezier = readonly [number, number, number, number];

/**
 * One named engine curve. The d3 kinds are exact polynomials (what the engine always used);
 * `bezier` is a CSS curve; `back-out` overshoots past 1 and settles (`overshoot` 0 = cubic-out).
 */
export type Easing =
  | { readonly kind: 'linear' | 'quad-out' | 'cubic-out' | 'cubic-in' | 'quad-in-out' }
  | { readonly kind: 'back-out'; readonly overshoot: number }
  | { readonly kind: 'bezier'; readonly points: Bezier };

function axis(a: number, b: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
}

function slope(a: number, b: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * a + 6 * u * t * (b - a) + 3 * t * t * (1 - b);
}

function newtonT(points: Bezier, x: number): number | undefined {
  let t = x;
  for (let i = 0; i < 8; i += 1) {
    const error = axis(points[0], points[2], t) - x;
    if (Math.abs(error) < 1e-7) return t;
    const d = slope(points[0], points[2], t);
    if (Math.abs(d) < 1e-6) return undefined;
    t -= error / d;
  }
  return undefined;
}

function bisectT(points: Bezier, x: number): number {
  let low = 0;
  let high = 1;
  let t = x;
  for (let i = 0; i < 40; i += 1) {
    const value = axis(points[0], points[2], t);
    if (Math.abs(value - x) < 1e-7) break;
    if (value < x) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return t;
}

/** CSS-style cubic-bezier easing: y for an x in 0..1 (clamped), exact at both ends. */
export function cubicBezier(points: Bezier, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return axis(points[1], points[3], newtonT(points, x) ?? bisectT(points, x));
}

const D3 = {
  linear: easeLinear,
  'quad-out': easeQuadOut,
  'cubic-out': easeCubicOut,
  'cubic-in': easeCubicIn,
  'quad-in-out': easeQuadInOut,
} as const;

/** The curve's value at progress `t`, clamped to 0..1 first; may pass 1 for `back-out`. */
export function ease(easing: Easing, t: number): number {
  const p = Math.min(1, Math.max(0, t));
  if (easing.kind === 'bezier') return cubicBezier(easing.points, p);
  if (easing.kind === 'back-out') return easeBackOut.overshoot(easing.overshoot)(p);
  return D3[easing.kind](p);
}
