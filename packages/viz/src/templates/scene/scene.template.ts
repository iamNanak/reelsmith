import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { withTitle } from '../../layout/title.js';
import { connectorBox, connectorPath } from './scene-arrows.js';
import {
  cellBox,
  entering,
  entranceOf,
  pieceItems,
  pieceStartMs,
  sceneGrid,
  type SceneGrid,
} from './scene-pieces.js';
import { placePieces } from './scene-place.js';
import { sceneAnchorChecks, sceneChecks } from './scene-checks.js';
import {
  isConnector,
  SceneSlots,
  type Piece,
  type SceneCell,
  type SceneData,
} from './slots.schema.js';

/** Everything one frame of the scene shares across its pieces. */
interface SceneFrame {
  readonly ctx: FrameContext;
  readonly grid: SceneGrid;
  readonly pieces: readonly Piece[];
  readonly cells: ReadonlyMap<number, SceneCell>;
  readonly starts: readonly number[];
  /** The newest shown piece on a cell: the one accent. */
  readonly newest: number | undefined;
}

/** The shown piece on a cell that started last (the later one on a tie). */
function newestShown(f: Omit<SceneFrame, 'newest'>): number | undefined {
  let newest: number | undefined;
  for (const n of f.cells.keys()) {
    const start = f.starts[n] ?? 0;
    if (start > f.ctx.motion.localMs) continue;
    if (newest === undefined || start >= (f.starts[newest] ?? 0)) newest = n;
  }
  return newest;
}

/** An arrow or line between the cells of its `from` and `to` pieces; nothing if either has none. */
function connectorItems(f: SceneFrame, piece: Piece, startMs: number): DisplayItem[] {
  const cellOfId = (id: string | undefined): SceneCell | undefined => {
    const n = f.pieces.findIndex((other) => other.id !== undefined && other.id === id);
    return f.cells.get(n);
  };
  const from = cellOfId(piece.from);
  const to = cellOfId(piece.to);
  if (from === undefined || to === undefined) return [];
  const c = { kind: piece.kind === 'arrow' ? 'arrow' : 'line', from, to } as const;
  const items = [connectorPath(f.ctx, f.grid, c)];
  const box = connectorBox(f.grid, c);
  return entering(f.ctx, { items, name: entranceOf(piece), startMs, box });
}

function pieceFrame(f: SceneFrame, piece: Piece, n: number): DisplayItem[] {
  const startMs = f.starts[n] ?? 0;
  if (isConnector(piece)) return connectorItems(f, piece, startMs);
  const cell = f.cells.get(n);
  if (cell === undefined || startMs > f.ctx.motion.localMs) return [];
  const box = cellBox(f.grid, cell);
  const color = n === f.newest ? 'accent' : 'text';
  const items = pieceItems(f.ctx, f.grid, { piece, n, cell: box, color, startMs });
  return entering(f.ctx, { items, name: entranceOf(piece), startMs, box });
}

/** Title on top; the 3×3 grid fills the rest; each piece enters on its word. */
function frame(data: SceneData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title);
  const base = {
    ctx,
    grid: sceneGrid(titled.body),
    pieces: data.pieces,
    cells: placePieces(data.pieces).cells,
    starts: data.pieces.map((piece) => pieceStartMs(piece, ctx.motion)),
  };
  const f: SceneFrame = { ...base, newest: newestShown(base) };
  return [...titled.items, ...data.pieces.flatMap((piece, n) => pieceFrame(f, piece, n))];
}

export const sceneTemplate = defineTemplate({
  id: 'scene',
  summary:
    'A small diagram that builds piece by piece on a 3×3 grid: icons, emoji, short text and numbers on cells, joined by arrows or lines that draw on; each piece appears on its spoken word (a cut word: the next spoken one; none after it: from the start) and the newest is highlighted. Place a piece on a cell or next to another piece. Data: title?, pieces (1–6: { id?, kind: icon|emoji|text|number|arrow|line, value, atWord?, entrance?, place: cell or { nextTo, side? }, from/to for arrow|line })',
  layouts: ['full-screen', 'split'],
  slots: SceneSlots,
  example: {
    pieces: [
      { id: 'me', kind: 'icon', value: 'user', place: 'left' },
      { id: 'money', kind: 'icon', value: 'indian-rupee', place: 'right', atWord: 1 },
      { kind: 'arrow', from: 'me', to: 'money', atWord: 1 },
    ],
  },
  check: sceneChecks,
  anchorChecks: sceneAnchorChecks,
  frame,
});
