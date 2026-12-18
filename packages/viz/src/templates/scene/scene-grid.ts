import type { Box } from '../../domain/safe-area.js';
import { isConnector, SCENE_CELLS, type Piece, type SceneCell } from './slots.schema.js';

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

/** Where the pieces sit, and the cells their arrows and lines run through. */
export interface PlacedPieces {
  readonly pieces: readonly Piece[];
  readonly cells: ReadonlyMap<number, SceneCell>;
  readonly crossed: ReadonlySet<SceneCell>;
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

/** A cell an arrow or line runs through: taken, but by no label (never shared). */
const CROSSED = -1;

/** What one row holds: the piece index on each column (CROSSED under a connector), if any. */
function rowPieces(placed: PlacedPieces, row: number): (number | undefined)[] {
  const cols: (number | undefined)[] = [undefined, undefined, undefined];
  for (const cell of placed.crossed) if (rowOf(cell) === row) cols[colOf(cell)] = CROSSED;
  for (const [n, cell] of placed.cells) if (rowOf(cell) === row) cols[colOf(cell)] = n;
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
export function textSpan(grid: SceneGrid, placed: PlacedPieces, n: number): Span {
  const cell = placed.cells.get(n) ?? 'center';
  const cols = rowPieces(placed, rowOf(cell));
  const col = colOf(cell);
  const row = { cols, pieces: placed.pieces };
  const left = freeCells(row, col, -1);
  const right = freeCells(row, col, 1);
  return {
    x: grid.box.x + (col - left) * grid.cellW,
    width: (1 + left + right) * grid.cellW,
  };
}

/** Samples per connector when finding the cells it runs through. */
const SAMPLES = 60;

/** The cells, other than its two ends, that the straight line between two cells' centres crosses. */
function cellsBetween(from: SceneCell, to: SceneCell): SceneCell[] {
  const [r0, c0, r1, c1] = [rowOf(from), colOf(from), rowOf(to), colOf(to)];
  const found = new Set<SceneCell>();
  // Mid-step samples never land exactly on a cell corner, which a line between diagonal
  // neighbours only touches.
  for (let k = 0; k < SAMPLES; k += 1) {
    const t = (k + 0.5) / SAMPLES;
    const row = Math.min(2, Math.floor(r0 + 0.5 + (r1 - r0) * t));
    const col = Math.min(2, Math.floor(c0 + 0.5 + (c1 - c0) * t));
    const cell = SCENE_CELLS[row * 3 + col] as SceneCell;
    if (cell !== from && cell !== to) found.add(cell);
  }
  return [...found];
}

/** One arrow or line, by piece index, and the cells it runs through between its two pieces. */
export interface Crossing {
  readonly n: number;
  readonly cells: readonly SceneCell[];
}

/** Each arrow or line whose two pieces sit on cells, with the cells its straight path crosses. */
export function connectorCrossings(
  pieces: readonly Piece[],
  cells: ReadonlyMap<number, SceneCell>,
): Crossing[] {
  const cellOf = (id: string | undefined): SceneCell | undefined =>
    cells.get(pieces.findIndex((piece) => piece.id !== undefined && piece.id === id));
  return pieces.flatMap((piece, n) => {
    if (!isConnector(piece)) return [];
    const [from, to] = [cellOf(piece.from), cellOf(piece.to)];
    return from === undefined || to === undefined ? [] : [{ n, cells: cellsBetween(from, to) }];
  });
}

/**
 * Every cell an arrow or line runs through between its two pieces. Worked out once per scene
 * from where the pieces are placed; a label's span never takes these cells.
 */
export function crossedCells(
  pieces: readonly Piece[],
  cells: ReadonlyMap<number, SceneCell>,
): Set<SceneCell> {
  return new Set(connectorCrossings(pieces, cells).flatMap((crossing) => crossing.cells));
}
