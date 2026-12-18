import type { Box } from '../../domain/safe-area.js';
import { SCENE_CELLS, type Piece, type SceneCell } from './slots.schema.js';

/** The 3×3 grid in canvas px: its box and one cell's size. */
export interface SceneGrid {
  readonly box: Box;
  readonly cellW: number;
  readonly cellH: number;
  /** The shorter cell side: glyphs, gaps and arrowheads scale with it. */
  readonly unit: number;
}

export function sceneGrid(box: Box): SceneGrid {
  const cellW = box.width / 3;
  const cellH = box.height / 3;
  return { box, cellW, cellH, unit: Math.min(cellW, cellH) };
}

const rowOf = (cell: SceneCell): number => Math.floor(SCENE_CELLS.indexOf(cell) / 3);
const colOf = (cell: SceneCell): number => SCENE_CELLS.indexOf(cell) % 3;

export function cellBox(grid: SceneGrid, cell: SceneCell): Box {
  return {
    x: grid.box.x + colOf(cell) * grid.cellW,
    y: grid.box.y + rowOf(cell) * grid.cellH,
    width: grid.cellW,
    height: grid.cellH,
  };
}

export function boxCentre(box: Box): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A left-to-right stretch of a row, in canvas px. */
export interface Span {
  readonly x: number;
  readonly width: number;
}

const wraps = (piece: Piece | undefined): boolean =>
  piece?.kind === 'text' || piece?.kind === 'number';

interface RowPieces {
  /** The piece index on each column of the row, if any. */
  readonly cols: readonly (number | undefined)[];
  readonly pieces: readonly Piece[];
}

/** What one row holds: the piece index on each column, if any. */
function rowPieces(cells: ReadonlyMap<number, SceneCell>, row: number): (number | undefined)[] {
  const cols: (number | undefined)[] = [undefined, undefined, undefined];
  for (const [n, cell] of cells) if (rowOf(cell) === row) cols[colOf(cell)] = n;
  return cols;
}

/**
 * Empty cells a text piece at `col` may take towards `step` (-1 left, +1 right): all of them up
 * to the grid's edge or a glyph; half of them when another text or number piece is beyond, which
 * takes the other half.
 */
function freeCells(row: RowPieces, col: number, step: number): number {
  const { cols, pieces } = row;
  let free = 0;
  let c = col + step;
  while (c >= 0 && c <= 2 && cols[c] === undefined) {
    free += 1;
    c += step;
  }
  const beyond = cols[c];
  return beyond !== undefined && wraps(pieces[beyond]) ? free / 2 : free;
}

/**
 * The stretch of its row a text or number piece may use: its own cell plus the empty cells
 * beside it (shared with a text piece on the far side). It depends on where every piece is
 * placed, not on which are shown yet, so a label never moves when a later piece appears.
 */
export function textSpan(
  grid: SceneGrid,
  placed: { pieces: readonly Piece[]; cells: ReadonlyMap<number, SceneCell> },
  n: number,
): Span {
  const cell = placed.cells.get(n) ?? 'center';
  const cols = rowPieces(placed.cells, rowOf(cell));
  const col = colOf(cell);
  const row = { cols, pieces: placed.pieces };
  const left = freeCells(row, col, -1);
  const right = freeCells(row, col, 1);
  return {
    x: grid.box.x + (col - left) * grid.cellW,
    width: (1 + left + right) * grid.cellW,
  };
}
