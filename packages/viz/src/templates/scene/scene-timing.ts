import type { DisplayItem } from '../../domain/display-list.js';
import { applyEntrance, entranceMs, type EntranceName } from '../../domain/entrances.js';
import type { Motion } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import { stepStartMs } from '../../domain/steps.js';
import type { FrameContext } from '../../domain/template.js';
import { isConnector, type Piece } from './slots.schema.js';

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

/** One frame at 24 fps: an entrance ends at least this long before the fade-out or cut. */
const FRAME_MS = 1000 / 24;

/** Local ms of the piece's own word (a cut word: the next shown one); 0 without one. */
function wordStartMs(piece: Piece, motion: Motion): number {
  if (piece.atWord === undefined) return 0;
  const step = { atWord: piece.atWord, do: 'reveal' } as const;
  return stepStartMs(step, motion.spoken, motion.beatsMs) ?? 0;
}

/** Early enough that the entrance ends a frame before the fade-out (a split: before the cut). */
function beforeExit(piece: Piece, startMs: number, motion: Motion): number {
  const latest = motion.exitStartMs - entranceMs(entranceOf(piece), motion.durationMs) - FRAME_MS;
  return Math.max(0, Math.min(startMs, latest));
}

/**
 * Local ms each piece starts entering. A piece starts on its word (none, or no shown word from it
 * on: with the visual); an arrow or line never before the pieces it joins. Every entrance ends
 * before the visual's exit, so a piece on the last word may start a little early.
 */
export function sceneStarts(pieces: readonly Piece[], motion: Motion): number[] {
  const own = pieces.map((piece) => beforeExit(piece, wordStartMs(piece, motion), motion));
  const startOf = (id: string | undefined): number => {
    const n = pieces.findIndex((piece) => piece.id !== undefined && piece.id === id);
    return own[n] ?? 0;
  };
  return pieces.map((piece, n) => {
    if (!isConnector(piece)) return own[n] ?? 0;
    const latest = Math.max(own[n] ?? 0, startOf(piece.from), startOf(piece.to));
    return beforeExit(piece, latest, motion);
  });
}

/** True once the piece's entrance is half done: it takes the accent from then on. */
export function halfIn(piece: Piece, startMs: number, motion: Motion): boolean {
  return motion.localMs >= startMs + entranceMs(entranceOf(piece), motion.durationMs) / 2;
}

/** How far each moving entrance travels, as a share of its box (entrances.ts). */
const RISE = 0.06;
const SLIDE = 0.25;
const BOUNCE = 0.3;
/** `pop` peaks at a scale of at most 1.12 about its box centre. */
const POP_GROWTH = 0.12;

/** Where the pop's centre may sit on one axis so its growth stays in [lo - roomLo, hi + roomHi]. */
function popOrigin(lo: number, size: number, room: { lo: number; hi: number }): number | undefined {
  const min = lo + size - room.hi / POP_GROWTH;
  const max = lo + room.lo / POP_GROWTH;
  return min > max ? undefined : Math.min(Math.max(lo + size / 2, min), max);
}

interface Room {
  readonly left: number;
  readonly right: number;
  readonly above: number;
  readonly below: number;
}

function roomIn(own: Box, grid: Box): Room {
  return {
    left: own.x - grid.x,
    right: grid.x + grid.width - (own.x + own.width),
    above: own.y - grid.y,
    below: grid.y + grid.height - (own.y + own.height),
  };
}

function popBox(own: Box, room: Room): Box | undefined {
  const ox = popOrigin(own.x, own.width, { lo: room.left, hi: room.right });
  const oy = popOrigin(own.y, own.height, { lo: room.above, hi: room.below });
  if (ox === undefined || oy === undefined) return undefined;
  return { ...own, x: ox - own.width / 2, y: oy - own.height / 2 };
}

/**
 * The box an entrance moves the piece by: its own drawn box, shrunk on the axis the entrance
 * moves along (or a pop's centre shifted) so the piece never leaves the grid. A pop with no room
 * at all fades in instead.
 */
export function entranceBox(
  name: EntranceName,
  own: Box,
  grid: Box,
): { name: EntranceName; box: Box } {
  const room = roomIn(own, grid);
  const tall = (share: number, space: number): Box => ({
    ...own,
    height: Math.min(own.height, Math.max(0, space) / share),
  });
  switch (name) {
    case 'rise':
      return { name, box: tall(RISE, room.below) };
    case 'slide-up':
      return { name, box: tall(SLIDE, room.below) };
    case 'bounce':
      return { name, box: tall(BOUNCE, room.above) };
    case 'slide-left':
      return { name, box: { ...own, width: Math.min(own.width, Math.max(0, room.right) / SLIDE) } };
    case 'pop': {
      const box = popBox(own, room);
      return box === undefined ? { name: 'fade', box: own } : { name, box };
    }
    default:
      return { name, box: own };
  }
}

/** A piece's items as its entrance leaves them `localMs` in; nothing before it starts. */
export function entering(
  ctx: FrameContext,
  piece: {
    items: readonly DisplayItem[];
    name: EntranceName;
    startMs: number;
    box: Box;
    grid: Box;
  },
): DisplayItem[] {
  const localMs = ctx.motion.localMs - piece.startMs;
  if (localMs < 0) return [];
  const { name, box } = entranceBox(piece.name, piece.box, piece.grid);
  const { items } = piece;
  return applyEntrance({ items, name, localMs, durationMs: ctx.motion.durationMs, box });
}
