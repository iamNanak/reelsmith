import type { DisplayColor, DisplayPath } from '../display-list.js';
import type { Box } from '../safe-area.js';
import { iconNode } from './lucide-icons.js';

/**
 * Lucide icons as display-list paths. Each SVG element (path, circle, rect, line, ellipse,
 * polyline) becomes absolute path data in the icon's 24x24 viewBox, then is scaled and moved
 * into canvas px, so render draws icons with the path items it already has.
 */

const VIEWBOX = 24;
/** Lucide's stroke width in viewBox units. */
const STROKE = 2;

/** Arguments per command: n is a number, f an arc flag (one char, may touch the next number). */
const ARGS: Readonly<Record<string, string>> = {
  M: 'nn',
  L: 'nn',
  T: 'nn',
  H: 'n',
  V: 'n',
  C: 'nnnnnn',
  S: 'nnnn',
  Q: 'nnnn',
  A: 'nnnffnn',
  Z: '',
};
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

interface Cursor {
  readonly d: string;
  i: number;
}

/** Current point and the start of the current subpath, in source units. */
interface Pen {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

/** Where source units land in canvas px: `x * s + dx`, `y * s + dy`. */
export interface Placement {
  readonly s: number;
  readonly dx: number;
  readonly dy: number;
}

/** One pass over path data: where the reader is, the pen, and the placement. */
interface Walk {
  readonly cursor: Cursor;
  readonly pen: Pen;
  readonly at: Placement;
}

function skipSeparators(c: Cursor): void {
  while (c.i < c.d.length && /[\s,]/.test(c.d.charAt(c.i))) c.i += 1;
}

function readArg(c: Cursor, kind: string): number | undefined {
  skipSeparators(c);
  if (kind === 'f') {
    const ch = c.d.charAt(c.i);
    if (ch !== '0' && ch !== '1') return undefined;
    c.i += 1;
    return Number(ch);
  }
  NUMBER.lastIndex = c.i;
  const match = NUMBER.exec(c.d);
  if (match === null) return undefined;
  c.i += match[0].length;
  return Number(match[0]);
}

/** One full set of arguments, or undefined when the next token is not one. */
function readArgs(c: Cursor, kinds: string): number[] | undefined {
  const args: number[] = [];
  for (const kind of kinds) {
    const value = readArg(c, kind);
    if (value === undefined) return undefined;
    args.push(value);
  }
  return args;
}

function readCommand(c: Cursor): string | undefined {
  skipSeparators(c);
  const letter = c.d.charAt(c.i);
  if (letter === '' || ARGS[letter.toUpperCase()] === undefined) return undefined;
  c.i += 1;
  return letter;
}

function toAbsolute(upper: string, args: readonly number[], pen: Pen): number[] {
  if (upper === 'H') return [(args[0] ?? 0) + pen.x];
  if (upper === 'V') return [(args[0] ?? 0) + pen.y];
  if (upper === 'A') {
    return [...args.slice(0, 5), (args[5] ?? 0) + pen.x, (args[6] ?? 0) + pen.y];
  }
  return args.map((value, k) => value + (k % 2 === 0 ? pen.x : pen.y));
}

function movePen(upper: string, abs: readonly number[], pen: Pen): void {
  if (upper === 'H') pen.x = abs[0] ?? pen.x;
  else if (upper === 'V') pen.y = abs[0] ?? pen.y;
  else {
    pen.x = abs[abs.length - 2] ?? pen.x;
    pen.y = abs[abs.length - 1] ?? pen.y;
  }
  if (upper === 'M') {
    pen.startX = pen.x;
    pen.startY = pen.y;
  }
}

function round(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Arc radii only scale; rotation and flags stay; the end point is placed. */
function arcArgs(abs: readonly number[], at: Placement): number[] {
  const [rx = 0, ry = 0, rotation = 0, large = 0, sweep = 0, ex = 0, ey = 0] = abs;
  return [rx * at.s, ry * at.s, rotation, large, sweep, ex * at.s + at.dx, ey * at.s + at.dy];
}

/** Absolute source-unit arguments to canvas px: points move and scale, arc radii only scale. */
function placeArgs(upper: string, abs: readonly number[], at: Placement): number[] {
  const x = (v: number): number => v * at.s + at.dx;
  const y = (v: number): number => v * at.s + at.dy;
  if (upper === 'H') return abs.map(x);
  if (upper === 'V') return abs.map(y);
  if (upper === 'A') return arcArgs(abs, at);
  return abs.map((v, k) => (k % 2 === 0 ? x(v) : y(v)));
}

/** Runs one command letter and its implicit repeats; returns the segments it wrote. */
function runCommand(walk: Walk, letter: string): string[] {
  const { cursor, pen, at } = walk;
  let upper = letter.toUpperCase();
  const relative = letter !== upper;
  if (upper === 'Z') {
    pen.x = pen.startX;
    pen.y = pen.startY;
    return ['Z'];
  }
  const out: string[] = [];
  for (;;) {
    const args = readArgs(cursor, ARGS[upper] ?? '');
    if (args === undefined) return out;
    const abs = relative ? toAbsolute(upper, args, pen) : args;
    movePen(upper, abs, pen);
    out.push(upper + placeArgs(upper, abs, at).map(round).join(' '));
    if (upper === 'M') upper = 'L';
  }
}

/**
 * SVG path data (any commands, absolute or relative, with implicit repeats) rewritten as
 * absolute commands with every point at `x * at.s + at.dx`, `y * at.s + at.dy`. Arc radii scale by `at.s`;
 * rotation and flags stay. Numbers are rounded to 2 decimals. Parsing stops at bad data.
 */
export function placePath(d: string, at: Placement): string {
  const walk: Walk = { cursor: { d, i: 0 }, pen: { x: 0, y: 0, startX: 0, startY: 0 }, at };
  const out: string[] = [];
  let letter = readCommand(walk.cursor);
  while (letter !== undefined) {
    out.push(...runCommand(walk, letter));
    letter = readCommand(walk.cursor);
  }
  return out.join('');
}

function num(attrs: Readonly<Record<string, string>>, key: string): number {
  const value = Number(attrs[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/** Up to 6 decimals, without float noise like 10.000000000000002. */
function fmt(value: number): string {
  return String(Number(value.toFixed(6)));
}

/** A circle (`r`, `r`) or ellipse (`rx`, `ry`) as two half arcs. */
function ellipsePath(
  attrs: Readonly<Record<string, string>>,
  rxKey: string,
  ryKey: string,
): string {
  const [cx, cy, rx, ry] = [
    num(attrs, 'cx'),
    num(attrs, 'cy'),
    num(attrs, rxKey),
    num(attrs, ryKey),
  ];
  const arc = `A${fmt(rx)} ${fmt(ry)} 0 1 0`;
  return `M${fmt(cx - rx)} ${fmt(cy)}${arc} ${fmt(cx + rx)} ${fmt(cy)}${arc} ${fmt(cx - rx)} ${fmt(cy)}Z`;
}

/** SVG's rect corner rule: a missing radius copies the other; both cap at half the side. */
function rectRadii(attrs: Readonly<Record<string, string>>, w: number, h: number): number[] {
  const rx = attrs.rx === undefined ? num(attrs, 'ry') : num(attrs, 'rx');
  const ry = attrs.ry === undefined ? rx : num(attrs, 'ry');
  return [Math.min(Math.max(rx, 0), w / 2), Math.min(Math.max(ry, 0), h / 2)];
}

function rectPath(attrs: Readonly<Record<string, string>>): string {
  const [x, y, w, h] = [
    num(attrs, 'x'),
    num(attrs, 'y'),
    num(attrs, 'width'),
    num(attrs, 'height'),
  ];
  const [rx = 0, ry = 0] = rectRadii(attrs, w, h);
  if (rx === 0 || ry === 0) {
    return `M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`;
  }
  const arc = (ex: number, ey: number): string =>
    `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(ex)} ${fmt(ey)}`;
  return [
    `M${fmt(x + rx)} ${fmt(y)}H${fmt(x + w - rx)}${arc(x + w, y + ry)}`,
    `V${fmt(y + h - ry)}${arc(x + w - rx, y + h)}`,
    `H${fmt(x + rx)}${arc(x, y + h - ry)}`,
    `V${fmt(y + ry)}${arc(x + rx, y)}Z`,
  ].join('');
}

function polylinePath(points: string): string {
  const nums = points
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  const pairs: string[] = [];
  for (let k = 0; k + 1 < nums.length; k += 2) pairs.push(`${nums[k] ?? ''} ${nums[k + 1] ?? ''}`);
  return pairs.length === 0 ? '' : `M${pairs.join('L')}`;
}

/** One SVG element as path data in its own (24x24 viewBox) units; '' for an unknown element. */
export function nodePath(tag: string, attrs: Readonly<Record<string, string>>): string {
  switch (tag) {
    case 'path':
      return attrs.d ?? '';
    case 'circle':
      return ellipsePath(attrs, 'r', 'r');
    case 'ellipse':
      return ellipsePath(attrs, 'rx', 'ry');
    case 'rect':
      return rectPath(attrs);
    case 'line':
      return `M${fmt(num(attrs, 'x1'))} ${fmt(num(attrs, 'y1'))}L${fmt(num(attrs, 'x2'))} ${fmt(num(attrs, 'y2'))}`;
    case 'polyline':
      return polylinePath(attrs.points ?? '');
    default:
      return '';
  }
}

/**
 * The named Lucide icon as stroked path items, scaled uniformly to fit `box` and centred in it,
 * with Lucide's 2-unit round-capped stroke. Elements Lucide fills (`fill="currentColor"`) are
 * filled too. Empty for an unknown icon.
 */
export function iconItems(
  name: string,
  place: { box: Box; color: DisplayColor; opacity?: number },
): DisplayPath[] {
  const node = iconNode(name);
  if (node === undefined) return [];
  const { box, color, opacity } = place;
  const s = Math.min(box.width, box.height) / VIEWBOX;
  const dx = box.x + (box.width - VIEWBOX * s) / 2;
  const dy = box.y + (box.height - VIEWBOX * s) / 2;
  const items: DisplayPath[] = [];
  for (const [tag, attrs] of node) {
    const d = placePath(nodePath(tag, attrs), { s, dx, dy });
    if (d === '') continue;
    items.push({
      kind: 'path',
      d,
      stroke: { color, widthPx: STROKE * s, cap: 'round' },
      ...(attrs.fill === 'currentColor' ? { fill: color } : {}),
      ...(opacity === undefined ? {} : { opacity }),
    });
  }
  return items;
}
