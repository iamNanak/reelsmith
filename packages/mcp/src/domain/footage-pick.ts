/**
 * Handing B-roll beats fresh shots of the user's footage: a beat is cut into 1.5–3 s pieces at
 * word edges, each piece takes an unused shot (tags matching the line first) and starts inside
 * it, clear of its cuts. Pure.
 */
import { wordsOf } from './footage-words.js';

export interface PoolShot {
  readonly id: string;
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly tags: readonly string[];
  readonly title: boolean;
  /** Blown up past the sharpness limit: never picked. */
  readonly soft?: boolean;
}

export interface TimedWord {
  readonly startMs: number;
  readonly endMs: number;
}

export interface BeatPiece {
  readonly startWord: number;
  readonly endWord: number;
  readonly lengthMs: number;
}

export const PIECE_MIN_MS = 1500;
export const PIECE_MAX_MS = 3000;
/** How far an in-point and out-point stay from the shot's cuts. */
const EDGE_MS = 120;

const spanMs = (words: readonly TimedWord[], from: number, to: number): number =>
  (words[to]?.endMs ?? 0) - (words[from]?.startMs ?? 0);

/**
 * The longest piece most shots can hold (the median usable length, within 1.5–3 s), so short
 * trailer shots are not passed over for the one long take.
 */
export function pieceMaxMs(pool: readonly Pick<PoolShot, 'startMs' | 'endMs'>[]): number {
  const usable = pool.map((s) => s.endMs - s.startMs - 2 * EDGE_MS).sort((a, b) => a - b);
  const middle = usable[Math.floor(usable.length / 2)] ?? PIECE_MAX_MS;
  return Math.max(PIECE_MIN_MS, Math.min(PIECE_MAX_MS, middle));
}

/** Words `startWord..endWord` in pieces of 1.5 s to `maxMs`; a short tail joins the one before. */
export function beatPieces(
  words: readonly TimedWord[],
  range: { readonly startWord: number; readonly endWord: number; readonly maxMs?: number },
): BeatPiece[] {
  const maxMs = range.maxMs ?? PIECE_MAX_MS;
  const pieces: BeatPiece[] = [];
  let from = range.startWord;
  for (let k = range.startWord; k <= range.endWord; k += 1) {
    const longEnough = spanMs(words, from, k) >= PIECE_MIN_MS;
    const nextTooLong = k < range.endWord && spanMs(words, from, k + 1) > maxMs;
    if (k === range.endWord || (longEnough && nextTooLong)) {
      pieces.push({ startWord: from, endWord: k, lengthMs: spanMs(words, from, k) });
      from = k + 1;
    }
  }
  const last = pieces.at(-1);
  const before = pieces.at(-2);
  if (last !== undefined && before !== undefined && last.lengthMs < PIECE_MIN_MS) {
    pieces.splice(-2, 2, {
      startWord: before.startWord,
      endWord: last.endWord,
      lengthMs: spanMs(words, before.startWord, last.endWord),
    });
  }
  return pieces;
}

/** Where a piece of `lengthMs` starts inside a shot: centred, so both cuts are furthest off. */
export function inPointMs(shot: Pick<PoolShot, 'startMs' | 'endMs'>, lengthMs: number): number {
  const room = shot.endMs - shot.startMs - lengthMs;
  return room <= 0 ? shot.startMs : Math.round(shot.startMs + room / 2);
}

const fits = (shot: PoolShot, lengthMs: number): boolean =>
  shot.endMs - shot.startMs >= lengthMs + 2 * EDGE_MS;

const matches = (shot: PoolShot, wanted: ReadonlySet<string>): number =>
  shot.tags.filter((tag) => wanted.has(tag)).length;

/** Files take turns, so consecutive beats come from different footage when there is some. */
function interleaved<T extends PoolShot>(pool: readonly T[]): T[] {
  const byFile = new Map<string, T[]>();
  for (const shot of pool) byFile.set(shot.path, [...(byFile.get(shot.path) ?? []), shot]);
  const lists = [...byFile.values()];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, k) => lists.flatMap((l) => l.slice(k, k + 1))).flat();
}

export interface ShotPicker<T extends PoolShot = PoolShot> {
  /** The best unused shot for a line and a length, or undefined when none is left. */
  pick(req: { readonly text: string; readonly lengthMs: number }): T | undefined;
}

/**
 * Every shot at most once in a reel (shots the plan already shows count as used), only shots
 * the piece fits inside clear of both cuts, never a soft one; tags naming the line first.
 */
export function createShotPicker<T extends PoolShot>(
  pool: readonly T[],
  alreadyUsed: readonly string[] = [],
): ShotPicker<T> {
  const order = interleaved(pool.filter((s) => s.soft !== true));
  const used = new Set(alreadyUsed);
  return {
    pick({ text, lengthMs }) {
      const wanted = new Set(wordsOf(text));
      const choices = order.filter(
        (s) => !used.has(s.id) && fits(s, lengthMs) && (!s.title || matches(s, wanted) > 0),
      );
      const best = choices.reduce<T | undefined>(
        (top, s) => (top === undefined || matches(s, wanted) > matches(top, wanted) ? s : top),
        undefined,
      );
      if (best !== undefined) used.add(best.id);
      return best;
    },
  };
}
