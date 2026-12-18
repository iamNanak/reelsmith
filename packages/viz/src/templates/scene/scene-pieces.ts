import type { DisplayColor, DisplayItem } from '../../domain/display-list.js';
import { glyphItems, parseGlyph } from '../../domain/glyph.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { boxCentre, cellBox, textSpan, type SceneGrid } from './scene-grid.js';
import { glyphRef, isConnector, type Piece, type SceneCell } from './slots.schema.js';

/** A glyph's square side, as a share of the shorter cell side. */
const GLYPH_SHARE = 0.7;
/** Space kept clear at each end of a text piece's span, as a share of the cell width. */
const SPAN_PAD_SHARE = 0.05;
const NUMBER_HEIGHT_SHARE = 0.45;
/** A text line's box with room for descenders (the same 1.25 the item bounds use). */
const LINE_BOX = 1.25;

/** A piece on a cell as drawn: the box it covers, and its items in a colour. */
export interface PieceShape {
  readonly box: Box;
  readonly draw: (color: DisplayColor) => DisplayItem[];
}

/** Where every piece sits: the pieces, their cells and the grid. */
export interface ScenePlan {
  readonly grid: SceneGrid;
  readonly pieces: readonly Piece[];
  readonly cells: ReadonlyMap<number, SceneCell>;
  /** Cells an arrow or line runs through: never part of a label's span. */
  readonly crossed: ReadonlySet<SceneCell>;
}

function glyphShape(plan: ScenePlan, piece: Piece, cell: Box): PieceShape | undefined {
  if (piece.kind !== 'icon' && piece.kind !== 'emoji') return undefined;
  const glyph = parseGlyph(glyphRef(piece.kind, piece.value ?? ''));
  if (glyph === undefined) return undefined;
  const side = GLYPH_SHARE * plan.grid.unit;
  const { x, y } = boxCentre(cell);
  const box = { x: x - side / 2, y: y - side / 2, width: side, height: side };
  return { box, draw: (color) => glyphItems(glyph, { box, color }) };
}

/** How a piece's text is sized in its room: numbers large in the display font, text in the body font. */
function fitOptions(ctx: FrameContext, piece: Piece, room: Box) {
  const number = piece.kind === 'number';
  return {
    text: piece.value ?? '',
    maxWidth: room.width,
    preferredPx: number ? room.height * NUMBER_HEIGHT_SHARE : ctx.bodyPx,
    font: number ? displayFont(ctx.theme) : bodyFont(ctx.theme),
    maxLines: number ? 1 : 2,
  };
}

function fitBlock(ctx: FrameContext, piece: Piece & { n: number }, room: Box): TextBlock {
  const path = `data.pieces[${String(piece.n)}].value`;
  return textBlock(ctx, { ...fitOptions(ctx, piece, room), path, x: 0, y: 0, align: 'center' });
}

/** Where a label is fitted: its span (its cell plus the free cells beside it), less the pads. */
function textRoom(plan: ScenePlan, n: number): Box {
  const cell = cellBox(plan.grid, plan.cells.get(n) as SceneCell);
  const pad = SPAN_PAD_SHARE * plan.grid.cellW;
  const span = textSpan(plan.grid, plan, n);
  return { x: span.x + pad, y: cell.y, width: span.width - 2 * pad, height: cell.height };
}

/**
 * A text that does not fit its room is already reported (TEXT_TOO_LONG): nothing of it is drawn,
 * so no text spills out of its span and no second, unfixable issue follows.
 */
function spilled(room: Box, cell: Box): PieceShape {
  return { box: { ...room, y: cell.y, height: cell.height }, draw: () => [] };
}

/**
 * A text or number piece: fitted to its room (see textRoom), centred on its own cell and pushed
 * sideways only as far as the room needs.
 */
function textShape(ctx: FrameContext, plan: ScenePlan, n: number): PieceShape {
  const piece = plan.pieces[n] as Piece;
  const cell = cellBox(plan.grid, plan.cells.get(n) as SceneCell);
  const room = textRoom(plan, n);
  const block = fitBlock(ctx, { ...piece, n }, room);
  if (block.width > room.width) return spilled(room, cell);
  const half = block.width / 2;
  const centre = boxCentre(cell).x;
  const x = Math.min(Math.max(centre, room.x + half), room.x + room.width - half);
  const top = cell.y + (cell.height - block.height) / 2;
  const height = block.height - lineHeight(block.sizePx) + LINE_BOX * block.sizePx;
  const box = { x: x - half, y: top, width: block.width, height };
  const items = block.items.map((item) => ({ ...item, x, y: item.y + top }));
  return { box, draw: (color) => items.map((item) => ({ ...item, color })) };
}

/**
 * The drawn shape of every piece on a cell, from where all pieces are placed (never from which
 * are shown), so nothing moves when a later piece appears.
 */
export function pieceShapes(ctx: FrameContext, plan: ScenePlan): Map<number, PieceShape> {
  const shapes = new Map<number, PieceShape>();
  for (const [n, cellName] of plan.cells) {
    const piece = plan.pieces[n];
    if (piece === undefined || isConnector(piece)) continue;
    const shape =
      piece.kind === 'text' || piece.kind === 'number'
        ? textShape(ctx, plan, n)
        : glyphShape(plan, piece, cellBox(plan.grid, cellName));
    if (shape !== undefined) shapes.set(n, shape);
  }
  return shapes;
}

const NUMBER_IN_TEXT = /\d[\d,]*(?:\.\d+)?/u;

/** The text with its first number at `p` (0..1) of its value, same decimals; at 1 the text. */
export function countedText(text: string, p: number): string {
  const match = NUMBER_IN_TEXT.exec(text);
  if (p >= 1 || match === null) return text;
  const raw = match[0];
  const [whole = '', fraction] = raw.split('.');
  const decimals = fraction?.length ?? 0;
  const value = Number(raw.replaceAll(',', '')) * Math.max(0, p);
  const [digits = '0', cents] = value.toFixed(decimals).split('.');
  const grouped = whole.includes(',') ? groupLike(digits, whole) : digits;
  const now = cents === undefined ? grouped : `${grouped}.${cents}`;
  return `${text.slice(0, match.index)}${now}${text.slice(match.index + raw.length)}`;
}

/**
 * `digits` grouped the way `source` is: its last group's size, then the size of the group before it
 * (3,3 for "1,000,000"; 3,2 for the Indian "1,00,000"), so a count never changes style on landing.
 */
function groupLike(digits: string, source: string): string {
  const groups = source.split(',');
  const last = groups.at(-1)?.length ?? 3;
  const rest = groups.length > 2 ? (groups.at(-2)?.length ?? last) : last;
  const parts: string[] = [];
  let end = digits.length;
  for (let size = last; end > 0; size = rest) {
    parts.unshift(digits.slice(Math.max(0, end - size), end));
    end -= size;
  }
  return parts.join(',');
}
