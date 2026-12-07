import type { DisplayColor, DisplayPath } from '../domain/display-list.js';

function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A full circle as SVG path data, drawn clockwise from its leftmost point. */
export function circlePathData(cx: number, cy: number, r: number): string {
  return `M${n(cx - r)},${n(cy)}A${n(r)},${n(r)},0,1,1,${n(cx + r)},${n(cy)}A${n(r)},${n(r)},0,1,1,${n(cx - r)},${n(cy)}Z`;
}

export function dot(options: {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill: DisplayColor;
}): DisplayPath {
  return { kind: 'path', d: circlePathData(options.cx, options.cy, options.r), fill: options.fill };
}

export interface ArcOptions {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  /** Radians, clockwise from 12 o'clock (the d3-shape convention). */
  readonly startAngle: number;
  readonly endAngle: number;
}

/** An open circular arc as SVG path data, for stroking (gauges and rings). */
export function arcPathData(options: ArcOptions): string {
  const { cx, cy, r, startAngle, endAngle } = options;
  const point = (angle: number): string =>
    `${n(cx + r * Math.sin(angle))},${n(cy - r * Math.cos(angle))}`;
  const sweep = endAngle - startAngle;
  if (Math.abs(sweep) >= Math.PI * 2 - 1e-6) return circlePathData(cx, cy, r);
  const largeArc = Math.abs(sweep) > Math.PI ? 1 : 0;
  const clockwise = sweep >= 0 ? 1 : 0;
  return `M${point(startAngle)}A${n(r)},${n(r)},0,${String(largeArc)},${String(clockwise)},${point(endAngle)}`;
}

/** A straight line as SVG path data. */
export function linePathData(
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
): string {
  return `M${n(from.x)},${n(from.y)}L${n(to.x)},${n(to.y)}`;
}
