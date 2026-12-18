import type { DisplayColor, DisplayItem } from '../../domain/display-list.js';
import { applyEntrance, entranceMs, type EntranceName } from '../../domain/entrances.js';
import { glyphItems, parseGlyph } from '../../domain/glyph.js';
import { easedProgress, type Motion } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import { stepStartMs } from '../../domain/steps.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { glyphRef, SCENE_CELLS, type Piece, type SceneCell } from './slots.schema.js';

/** The 3×3 grid in canvas px: its box and one cell's size. */
export interface SceneGrid {
  readonly box: Box;
  readonly cellW: number;
  readonly cellH: number;
  /** The shorter cell side: glyphs, gaps and arrowheads scale with it. */
  readonly unit: number;
}

/** A glyph's square side, as a share of the shorter cell side. */
export const GLYPH_SHARE = 0.7;
const TEXT_WIDTH_SHARE = 0.9;
const NUMBER_HEIGHT_SHARE = 0.45;

export function sceneGrid(box: Box): SceneGrid {
  const cellW = box.width / 3;
  const cellH = box.height / 3;
  return { box, cellW, cellH, unit: Math.min(cellW, cellH) };
}

export function cellBox(grid: SceneGrid, cell: SceneCell): Box {
  const index = SCENE_CELLS.indexOf(cell);
  return {
    x: grid.box.x + (index % 3) * grid.cellW,
    y: grid.box.y + Math.floor(index / 3) * grid.cellH,
    width: grid.cellW,
    height: grid.cellH,
  };
}

export function boxCentre(box: Box): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Local ms the piece appears: its word's start (a cut word: the next shown word, on a beat when
 * one is near); 0 without a word, or when no word from it on is shown.
 */
export function pieceStartMs(piece: Piece, motion: Motion): number {
  if (piece.atWord === undefined) return 0;
  const step = { atWord: piece.atWord, do: 'reveal' } as const;
  return stepStartMs(step, motion.spoken, motion.beatsMs) ?? 0;
}

const DEFAULT_ENTRANCE: Readonly<Record<Piece['kind'], EntranceName>> = {
  icon: 'pop',
  emoji: 'pop',
  text: 'fade',
  number: 'count-up',
  arrow: 'draw-on',
  line: 'draw-on',
};

export function entranceOf(piece: Piece): EntranceName {
  return piece.entrance ?? DEFAULT_ENTRANCE[piece.kind];
}

/** A piece's items as its entrance leaves them `localMs` in; nothing before it starts. */
export function entering(
  ctx: FrameContext,
  piece: { items: readonly DisplayItem[]; name: EntranceName; startMs: number; box: Box },
): DisplayItem[] {
  const localMs = ctx.motion.localMs - piece.startMs;
  if (localMs < 0) return [];
  const { items, name, box } = piece;
  return applyEntrance({ items, name, localMs, durationMs: ctx.motion.durationMs, box });
}

const NUMBER_IN_TEXT = /\d[\d,]*(?:\.\d+)?/u;

/** The text with its first number at `p` (0..1) of its value, same decimals; at 1 the text. */
export function countedText(text: string, p: number): string {
  const match = NUMBER_IN_TEXT.exec(text);
  if (p >= 1 || match === null) return text;
  const raw = match[0];
  const decimals = raw.split('.')[1]?.length ?? 0;
  const value = Number(raw.replaceAll(',', '')) * Math.max(0, p);
  const now = raw.includes(',')
    ? value.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : value.toFixed(decimals);
  return `${text.slice(0, match.index)}${now}${text.slice(match.index + raw.length)}`;
}

/** Shifts a text block so it is centred on the cell's centre line. */
function centred(block: TextBlock, cell: Box): DisplayItem[] {
  const dy = cell.y + (cell.height - block.height) / 2;
  return block.items.map((item) => ({ ...item, y: item.y + dy }));
}

/** What a piece on a cell needs to be drawn. */
export interface PieceDraw {
  readonly piece: Piece;
  readonly n: number;
  readonly cell: Box;
  readonly color: DisplayColor;
}

function glyphPiece(grid: SceneGrid, d: PieceDraw, kind: 'icon' | 'emoji'): DisplayItem[] {
  const glyph = parseGlyph(glyphRef(kind, d.piece.value ?? ''));
  if (glyph === undefined) return [];
  const side = GLYPH_SHARE * grid.unit;
  const { x, y } = boxCentre(d.cell);
  const box = { x: x - side / 2, y: y - side / 2, width: side, height: side };
  return glyphItems(glyph, { box, color: d.color });
}

function textPiece(ctx: FrameContext, d: PieceDraw, number: boolean): TextBlock {
  return textBlock(ctx, {
    text: d.piece.value ?? '',
    path: `data.pieces.${String(d.n)}.value`,
    x: d.cell.x + d.cell.width / 2,
    y: 0,
    maxWidth: d.cell.width * TEXT_WIDTH_SHARE,
    preferredPx: number ? d.cell.height * NUMBER_HEIGHT_SHARE : ctx.bodyPx,
    font: number ? displayFont(ctx.theme) : bodyFont(ctx.theme),
    maxLines: number ? 1 : 2,
    align: 'center',
    color: d.color,
  });
}

/**
 * A number sized for its final text, so the font never changes while it counts up over its
 * count-up entrance (from `startMs`).
 */
function numberPiece(ctx: FrameContext, d: PieceDraw, startMs: number): DisplayItem[] {
  const items = centred(textPiece(ctx, d, true), d.cell);
  if (entranceOf(d.piece) !== 'count-up') return items;
  const endMs = startMs + entranceMs('count-up', ctx.motion.durationMs);
  const p = easedProgress(ctx.motion.localMs, startMs, endMs);
  return items.map((item) =>
    item.kind === 'text' ? { ...item, text: countedText(item.text, p) } : item,
  );
}

/** An icon, emoji, text or number piece on its cell, before its entrance. */
export function pieceItems(
  ctx: FrameContext,
  grid: SceneGrid,
  draw: PieceDraw & { startMs: number },
): DisplayItem[] {
  switch (draw.piece.kind) {
    case 'icon':
    case 'emoji':
      return glyphPiece(grid, draw, draw.piece.kind);
    case 'text':
      return centred(textPiece(ctx, draw, false), draw.cell);
    case 'number':
      return numberPiece(ctx, draw, draw.startMs);
    default:
      return [];
  }
}
