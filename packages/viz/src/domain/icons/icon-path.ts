import type { DisplayColor, DisplayPath } from '../display-list.js';
import type { Box } from '../safe-area.js';
import { iconNode } from './lucide-icons.js';
import { placePath } from './svg-path.js';

/**
 * Lucide icons as display-list paths. Each SVG element (path, circle, rect, line, ellipse,
 * polyline) becomes absolute path data in the icon's 24x24 viewBox, then is scaled and moved
 * into canvas px, so render draws icons with the path items it already has.
 */

const VIEWBOX = 24;
/** Lucide's stroke width in viewBox units. */
const STROKE = 2;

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

/** One icon element in its own 24x24 units: path data and whether Lucide fills it. */
interface Piece {
  readonly d: string;
  readonly filled: boolean;
}

const PIECES = new Map<string, readonly Piece[]>();

/** Per-name cache: icons are drawn every frame, so the element-to-path work runs once. */
function piecesOf(name: string): readonly Piece[] | undefined {
  const cached = PIECES.get(name);
  if (cached !== undefined) return cached;
  const node = iconNode(name);
  if (node === undefined) return undefined;
  const pieces = node
    .map(([tag, attrs]) => ({ d: nodePath(tag, attrs), filled: attrs.fill === 'currentColor' }))
    .filter((piece) => piece.d !== '');
  PIECES.set(name, pieces);
  return pieces;
}

/**
 * The named Lucide icon as stroked path items, scaled uniformly to fit `box` and centred in it,
 * with Lucide's 2-unit stroke, round-capped and round-joined. Elements Lucide fills (`fill="currentColor"`) are
 * filled too. Empty for an unknown icon.
 */
export function iconItems(
  name: string,
  place: { box: Box; color: DisplayColor; opacity?: number },
): DisplayPath[] {
  const { box, color, opacity } = place;
  const s = Math.min(box.width, box.height) / VIEWBOX;
  const dx = box.x + (box.width - VIEWBOX * s) / 2;
  const dy = box.y + (box.height - VIEWBOX * s) / 2;
  return (piecesOf(name) ?? []).flatMap((piece): DisplayPath[] => {
    const d = placePath(piece.d, { s, dx, dy });
    if (d === '') return [];
    return [
      {
        kind: 'path',
        d,
        stroke: { color, widthPx: STROKE * s, cap: 'round', join: 'round' },
        ...(piece.filled ? { fill: color } : {}),
        ...(opacity === undefined ? {} : { opacity }),
      },
    ];
  });
}
