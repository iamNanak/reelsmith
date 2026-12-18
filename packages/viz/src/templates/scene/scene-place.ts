import type { VizIssue } from '../../domain/template.js';
import { isConnector, SCENE_CELLS, type Piece, type SceneCell } from './slots.schema.js';

/** Where each placed piece sits (by piece index) and what kept the others off the grid. */
export interface Placement {
  readonly cells: Map<number, SceneCell>;
  readonly issues: VizIssue[];
}

type Side = 'left' | 'right' | 'above' | 'below';

const STEP: Readonly<Record<Side, readonly [number, number]>> = {
  left: [0, -1],
  right: [0, 1],
  above: [-1, 0],
  below: [1, 0],
};

const at = (n: number, field?: string): string =>
  `data.pieces[${String(n)}]${field === undefined ? '' : `.${field}`}`;

/** The cell one step to `side` of `cell`, or undefined off the 3×3 grid. */
function neighbour(cell: SceneCell, side: Side): SceneCell | undefined {
  const index = SCENE_CELLS.indexOf(cell);
  const [dRow, dCol] = STEP[side];
  const row = Math.floor(index / 3) + dRow;
  const col = (index % 3) + dCol;
  if (row < 0 || row > 2 || col < 0 || col > 2) return undefined;
  return SCENE_CELLS[row * 3 + col];
}

/** How a piece is named in messages: its index, and its id when it has one. */
function label(pieces: readonly Piece[], n: number): string {
  const id = pieces[n]?.id;
  return `${String(n)}${id === undefined ? '' : ` ("${id}")`}`;
}

/** Index of the first piece with each id; later repeats are duplicates. */
function idIndex(pieces: readonly Piece[]): { ids: Map<string, number>; issues: VizIssue[] } {
  const ids = new Map<string, number>();
  const issues: VizIssue[] = [];
  pieces.forEach((piece, n) => {
    if (piece.id === undefined) return;
    const first = ids.get(piece.id);
    if (first === undefined) {
      ids.set(piece.id, n);
      return;
    }
    issues.push({
      severity: 'error',
      code: 'PIECE_ID_DUPLICATE',
      path: at(n, 'id'),
      message: `Pieces ${String(first)} and ${String(n)} share the id "${piece.id}".`,
      hint: 'Give every piece its own id.',
    });
  });
  return { ids, issues };
}

/** The ids a piece names: nextTo (under place), from and to. */
function references(piece: Piece): [field: string, id: string][] {
  const { place, from, to } = piece;
  return [
    ...(typeof place === 'object' ? [['place', place.nextTo] as [string, string]] : []),
    ...(from === undefined ? [] : [['from', from] as [string, string]]),
    ...(to === undefined ? [] : [['to', to] as [string, string]]),
  ];
}

function targetHint(choices: readonly string[]): string {
  return choices.length === 0
    ? 'Give the pieces on cells an id.'
    : `Use one of: ${choices.join(', ')}.`;
}

/** nextTo, from and to must name a piece that sits on a cell (not an arrow or line). */
function targetIssues(pieces: readonly Piece[], ids: ReadonlyMap<string, number>): VizIssue[] {
  const onCells = [...ids].filter(([, n]) => !isConnector(pieces[n] as Piece)).map(([id]) => id);
  return pieces.flatMap((piece, n) =>
    references(piece)
      .filter(([, id]) => !onCells.includes(id))
      .map(([field, id]): VizIssue => {
        const why = ids.has(id)
          ? 'which is an arrow or line, not a piece on a cell'
          : 'but no piece has that id';
        return {
          severity: 'error',
          code: 'PIECE_TARGET_UNKNOWN',
          path: at(n, field),
          message: `Piece ${String(n)} points at "${id}", ${why}`,
          hint: targetHint(onCells.filter((other) => other !== piece.id)),
        };
      }),
  );
}

interface Resolver {
  readonly pieces: readonly Piece[];
  readonly ids: ReadonlyMap<string, number>;
  readonly resolved: Map<number, SceneCell | undefined>;
  readonly visiting: number[];
  readonly issues: VizIssue[];
}

function cycleIssue(r: Resolver, n: number): VizIssue {
  const loop = r.visiting.slice(r.visiting.indexOf(n)).concat(n);
  const names = loop.map((i) => r.pieces[i]?.id ?? String(i)).join(' → ');
  return {
    severity: 'error',
    code: 'PIECE_PLACE_CYCLE',
    path: at(n, 'place'),
    message: `Pieces are placed next to each other in a loop: ${names}.`,
    hint: 'Put one piece of the loop on a cell (e.g. "center") and place the others next to it.',
  };
}

function offGridIssue(r: Resolver, n: number, base: SceneCell): VizIssue {
  return {
    severity: 'error',
    code: 'PIECE_OFF_GRID',
    path: at(n, 'place'),
    message: `Piece ${label(r.pieces, n)} would sit off the 3×3 grid: its neighbour is on "${base}".`,
    hint: 'Pick another side, or move the neighbour toward the centre.',
  };
}

/** The cell a piece's own `place` gives, following one nextTo step. */
function placeOf(r: Resolver, n: number): SceneCell | undefined {
  const piece = r.pieces[n];
  if (piece?.place === undefined || isConnector(piece)) return undefined;
  if (typeof piece.place === 'string') return piece.place;
  const target = r.ids.get(piece.place.nextTo);
  if (target === undefined) return undefined; // reported by targetIssues
  const base = cellOf(r, target);
  if (base === undefined) return undefined;
  const cell = neighbour(base, piece.place.side ?? 'right');
  if (cell === undefined) r.issues.push(offGridIssue(r, n, base));
  return cell;
}

/** Resolves a piece's cell once; a nextTo loop is reported where it closes and stops there. */
function cellOf(r: Resolver, n: number): SceneCell | undefined {
  if (r.resolved.has(n)) return r.resolved.get(n);
  if (r.visiting.includes(n)) {
    r.issues.push(cycleIssue(r, n));
    r.resolved.set(n, undefined);
    return undefined;
  }
  r.visiting.push(n);
  const cell = placeOf(r, n);
  r.visiting.pop();
  if (!r.resolved.has(n)) r.resolved.set(n, cell);
  return r.resolved.get(n);
}

/** " Free cells: …" for an overlap hint, or "" when the grid is full. */
function freeCells(cells: ReadonlyMap<number, SceneCell>): string {
  const taken = new Set(cells.values());
  const free = SCENE_CELLS.filter((cell) => !taken.has(cell));
  return free.length === 0 ? '' : ` Free cells: ${free.join(', ')}.`;
}

/** Two pieces on one cell: reported on the later one, naming both. */
function overlapIssues(
  pieces: readonly Piece[],
  cells: ReadonlyMap<number, SceneCell>,
): VizIssue[] {
  const taken = new Map<SceneCell, number>();
  const issues: VizIssue[] = [];
  for (const [n, cell] of [...cells].sort((a, b) => a[0] - b[0])) {
    const first = taken.get(cell);
    if (first === undefined) {
      taken.set(cell, n);
      continue;
    }
    issues.push({
      severity: 'error',
      code: 'PIECES_OVERLAP',
      path: at(n, 'place'),
      message: `Piece ${label(pieces, n)} and piece ${label(pieces, first)} both land on "${cell}".`,
      hint: `Move one of them to a free cell.${freeCells(cells)}`,
    });
  }
  return issues;
}

/**
 * Puts every icon, emoji, text and number piece on the 3×3 grid: on the cell it names, or one
 * step beside the piece it is `nextTo` (right by default). Arrows and lines get no cell.
 */
export function placePieces(pieces: readonly Piece[]): Placement {
  const { ids, issues: idIssues } = idIndex(pieces);
  const r: Resolver = { pieces, ids, resolved: new Map(), visiting: [], issues: [] };
  pieces.forEach((_, n) => cellOf(r, n));
  const cells = new Map<number, SceneCell>();
  for (const [n, cell] of [...r.resolved].sort((a, b) => a[0] - b[0])) {
    if (cell !== undefined) cells.set(n, cell);
  }
  return {
    cells,
    issues: [
      ...idIssues,
      ...targetIssues(pieces, ids),
      ...r.issues,
      ...overlapIssues(pieces, cells),
    ],
  };
}
