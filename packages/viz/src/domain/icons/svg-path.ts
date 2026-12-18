/** Moves SVG path data into canvas px: absolute commands, scaled and offset. */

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
