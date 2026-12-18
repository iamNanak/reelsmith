import type { DisplayItem } from '../../domain/display-list.js';
import { entranceMs } from '../../domain/entrances.js';
import { easedProgress } from '../../domain/motion.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { withTitle } from '../../layout/title.js';
import { connectorShape } from './scene-arrows.js';
import { sceneAnchorChecks, sceneChecks } from './scene-checks.js';
import { crossedCells, sceneGrid } from './scene-grid.js';
import { countedText, pieceShapes, type PieceShape, type ScenePlan } from './scene-pieces.js';
import { placePieces } from './scene-place.js';
import { entering, entranceOf, halfIn, sceneStarts } from './scene-timing.js';
import { isConnector, SceneSlots, type Piece, type SceneData } from './slots.schema.js';

/** Everything one frame of the scene shares across its pieces. */
interface SceneFrame extends ScenePlan {
  readonly ctx: FrameContext;
  readonly shapes: ReadonlyMap<number, PieceShape>;
  readonly starts: readonly number[];
  /** The piece in the accent: the newest that is half in (or the newest shown before any is). */
  readonly accent: number | undefined;
}

/** The shown piece on a cell that started last, preferring those whose entrance is half done. */
function accentPiece(f: Omit<SceneFrame, 'accent'>): number | undefined {
  const { localMs } = f.ctx.motion;
  const shown = [...f.shapes.keys()].filter((n) => (f.starts[n] ?? 0) <= localMs);
  const half = shown.filter((n) => halfIn(f.pieces[n] as Piece, f.starts[n] ?? 0, f.ctx.motion));
  const pool = half.length > 0 ? half : shown;
  return pool.reduce<number | undefined>(
    (best, n) => (best === undefined || (f.starts[n] ?? 0) >= (f.starts[best] ?? 0) ? n : best),
    undefined,
  );
}

function enter(
  f: SceneFrame,
  n: number,
  shape: { items: DisplayItem[]; box: PieceShape['box'] },
): DisplayItem[] {
  const piece = f.pieces[n] as Piece;
  const startMs = f.starts[n] ?? 0;
  const { items, box } = shape;
  return entering(f.ctx, { items, name: entranceOf(piece), startMs, box, grid: f.grid.box });
}

/** An arrow or line between the drawn boxes of its `from` and `to` pieces. */
function connectorItems(f: SceneFrame, n: number): DisplayItem[] {
  const piece = f.pieces[n] as Piece;
  const shapeOf = (id: string | undefined): PieceShape | undefined =>
    f.shapes.get(f.pieces.findIndex((other) => other.id !== undefined && other.id === id));
  const from = shapeOf(piece.from);
  const to = shapeOf(piece.to);
  if (from === undefined || to === undefined) return [];
  const kind = piece.kind === 'arrow' ? 'arrow' : 'line';
  const shape = connectorShape(f.ctx, f.grid, { kind, from: from.box, to: to.box });
  if (shape === undefined) {
    reportTooShort(f.ctx, n, piece);
    return [];
  }
  return enter(f, n, { items: [shape.path], box: shape.box });
}

/** The pieces sit too close for the arrow or line to read: it is left out, with a warning. */
function reportTooShort(ctx: FrameContext, n: number, piece: Piece): void {
  const what = `${piece.kind} from "${piece.from ?? ''}" to "${piece.to ?? ''}"`;
  ctx.report({
    severity: 'warning',
    code: 'CONNECTOR_TOO_SHORT',
    path: `data.pieces[${String(n)}]`,
    message: `Piece ${String(n)} (${what}) has no room to show between them.`,
    hint: 'Leave an empty cell between the two pieces, or place them on a diagonal.',
  });
}

/** A number counting up over its count-up entrance, at the size of its final text. */
function counted(f: SceneFrame, n: number, items: DisplayItem[]): DisplayItem[] {
  const piece = f.pieces[n] as Piece;
  if (piece.kind !== 'number' || entranceOf(piece) !== 'count-up') return items;
  const startMs = f.starts[n] ?? 0;
  const endMs = startMs + entranceMs('count-up', f.ctx.motion.durationMs);
  const p = easedProgress(f.ctx.motion.localMs, startMs, endMs);
  return items.map((item) =>
    item.kind === 'text' ? { ...item, text: countedText(item.text, p) } : item,
  );
}

function pieceFrame(f: SceneFrame, n: number): DisplayItem[] {
  if (isConnector(f.pieces[n] as Piece)) return connectorItems(f, n);
  const shape = f.shapes.get(n);
  if (shape === undefined) return [];
  const items = counted(f, n, shape.draw(n === f.accent ? 'accent' : 'text'));
  return enter(f, n, { items, box: shape.box });
}

/** Title on top; the 3×3 grid fills the rest; each piece enters on its word. */
function frame(data: SceneData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title);
  const { cells } = placePieces(data.pieces);
  const plan = {
    grid: sceneGrid(titled.body),
    pieces: data.pieces,
    cells,
    crossed: crossedCells(data.pieces, cells),
  };
  const base = {
    ...plan,
    ctx,
    shapes: pieceShapes(ctx, plan),
    starts: sceneStarts(data.pieces, ctx.motion),
  };
  const f: SceneFrame = { ...base, accent: accentPiece(base) };
  return [...titled.items, ...data.pieces.flatMap((_, n) => pieceFrame(f, n))];
}

export const sceneTemplate = defineTemplate({
  id: 'scene',
  summary:
    'A small diagram that builds piece by piece on a 3×3 grid: icons, emoji, short text and numbers on cells, joined by arrows or lines that draw on (never through another piece); each piece appears on its spoken word (a cut word: the next spoken one; none after it: from the start) and the newest is highlighted. Place a piece on a cell or next to another piece. Labels: one or two short words; on 9:16 a word of up to 5 letters, or up to 12 when the cell beside it on the row is empty and no arrow or line runs through it (9 when a text piece on the far side shares that cell); write numbers short (₹4.5L, 25k). Data: title?, pieces (1–6, arrows and lines included: { id?, kind: icon|emoji|text|number|arrow|line, value, atWord?, entrance?, place: cell or { nextTo, side? }, from/to for arrow|line })',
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
