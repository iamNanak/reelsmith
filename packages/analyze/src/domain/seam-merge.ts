import type { ChunkWindow } from './chunks.js';
import { seamBetween } from './chunks.js';
import type { RawWord } from './tokens-to-words.js';

/** One chunk's words, already shifted to source time. */
export interface ChunkWords {
  readonly window: ChunkWindow;
  readonly words: readonly RawWord[];
}

/** Two chunks put the same spoken word at most this far apart (whisper's timing spread). */
const ANCHOR_SLACK_MS = 400;

const bare = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const mid = (word: RawWord): number => (word.startMs + word.endMs) / 2;

interface Overlap {
  readonly startMs: number;
  readonly endMs: number;
  readonly seamMs: number;
}

interface Anchor {
  readonly left: number;
  readonly right: number;
}

/** The same spoken word in both chunks: same letters, nearly the same start. */
function samePair(l: RawWord, r: RawWord): boolean {
  const text = bare(l.text);
  return text !== '' && text === bare(r.text) && Math.abs(l.startMs - r.startMs) <= ANCHOR_SLACK_MS;
}

/** The pair of words both chunks heard (same text, nearly the same time) nearest the seam. */
function findAnchor(
  left: readonly RawWord[],
  right: readonly RawWord[],
  overlap: Overlap,
): Anchor | undefined {
  const tail = left.findIndex((word) => word.endMs > overlap.startMs);
  const head = right.findIndex((word) => word.startMs >= overlap.endMs);
  const rightEnd = head === -1 ? right.length : head;
  let best: (Anchor & { readonly distance: number }) | undefined;
  for (let i = tail === -1 ? left.length : tail; i < left.length; i++) {
    for (let j = 0; j < rightEnd; j++) {
      const l = left[i];
      const r = right[j];
      if (l === undefined || r === undefined || !samePair(l, r)) continue;
      const distance = Math.abs((mid(l) + mid(r)) / 2 - overlap.seamMs);
      if (best === undefined || distance < best.distance) best = { left: i, right: j, distance };
    }
  }
  return best;
}

/** True when the two words cover more than half of the shorter one: the same sound. */
function sameSound(a: RawWord, b: RawWord): boolean {
  const shared = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
  const shorter = Math.min(a.endMs - a.startMs, b.endMs - b.startMs);
  return shared > 0 && shared * 2 > shorter;
}

/** No shared word: the left chunk speaks before the seam, the right one after it. */
function joinAtTime(left: readonly RawWord[], right: readonly RawWord[], seamMs: number) {
  const kept = left.filter((word) => mid(word) < seamMs);
  const last = kept.at(-1);
  const after = right.filter((word) => mid(word) >= seamMs);
  const first = after[0];
  const duplicate = last !== undefined && first !== undefined && sameSound(last, first);
  return [...kept, ...(duplicate ? after.slice(1) : after)];
}

/**
 * Joins two neighbouring chunks' words. Both heard the overlap, so a word there usually
 * appears twice: the copy pair nearest the seam is the anchor, and the left chunk speaks up to
 * it, the right one after it. That keeps each seam word exactly once even when the chunks put
 * it on opposite sides of the seam.
 */
function joinChunks(left: readonly RawWord[], right: readonly RawWord[], overlap: Overlap) {
  const anchor = findAnchor(left, right, overlap);
  if (anchor === undefined) return joinAtTime(left, right, overlap.seamMs);
  return [...left.slice(0, anchor.left + 1), ...right.slice(anchor.right + 1)];
}

/** Every chunk's words as one transcript, each word once, in time order. */
export function mergeChunkWords(chunks: readonly ChunkWords[]): RawWord[] {
  let merged: RawWord[] = [];
  let previous: ChunkWindow | undefined;
  for (const chunk of chunks) {
    const words = [...chunk.words].sort((x, y) => x.startMs - y.startMs);
    merged =
      previous === undefined
        ? words
        : joinChunks(merged, words, {
            startMs: chunk.window.startMs,
            endMs: previous.endMs,
            seamMs: seamBetween(previous, chunk.window),
          });
    previous = chunk.window;
  }
  return merged;
}
