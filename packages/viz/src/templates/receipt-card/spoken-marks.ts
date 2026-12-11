import type { DisplayItem, TextHighlight } from '../../domain/display-list.js';
import type { Motion } from '../../domain/motion.js';
import { matchSpoken, type WordMatch } from '../../domain/quote-match.js';
import type { Piece } from './card-stack.js';

/** Yellow marker at 40%, as in a reader's highlight; a literal so every style shows the same pen. */
export const MARKER = '#facc1566';

/** How far each card word's highlight has grown at this frame, 0..1, by card word index. */
export type Reveal = (word: number) => number;

const NONE: Reveal = () => 0;

/** Card words split as the text wrapper splits them, so line words line up with these. */
export function cardWords(text: string): string[] {
  return text.split(/\s+/u).filter((word) => word !== '');
}

function grown(match: WordMatch, localMs: number): number {
  if (localMs < match.startMs) return 0;
  const length = Math.max(1, match.endMs - match.startMs);
  return Math.min(1, (localMs - match.startMs) / length);
}

/** Each card word's growth at `motion.localMs`, from the words heard over this visual. */
export function spokenReveal(words: readonly string[], motion: Motion): Reveal {
  const spoken = motion.spoken ?? [];
  if (spoken.length === 0 || words.length === 0) return NONE;
  const byWord = new Map(matchSpoken(words, spoken).map((m) => [m.word, m]));
  if (byWord.size === 0) return NONE;
  return (word) => {
    const match = byWord.get(word);
    return match === undefined ? 0 : grown(match, motion.localMs);
  };
}

interface Run {
  readonly from: number;
  to: number;
}

/** Marker boxes for one line whose first word is card word `first`; full words join up. */
export function lineMarks(line: string, first: number, reveal: Reveal): TextHighlight[] {
  const runs: Run[] = [];
  let open = false;
  let at = 0;
  line.split(' ').forEach((word, k) => {
    const shown = reveal(first + k);
    if (shown > 0) {
      const to = at + (shown >= 1 ? word.length : shown * word.length);
      const last = runs.at(-1);
      if (open && last !== undefined) last.to = to;
      else runs.push({ from: at, to });
    }
    open = shown >= 1;
    at += word.length + 1;
  });
  return runs.map(({ from, to }) => ({ from, to, fill: MARKER }));
}

/** The text items of a piece, marked line by line from card word `first` on. */
export function markedPiece(piece: Piece, first: number, reveal: Reveal): Piece {
  if (reveal === NONE) return piece;
  return {
    height: piece.height,
    place: (top) => {
      let next = first;
      return piece.place(top).map((item): DisplayItem => {
        if (item.kind !== 'text') return item;
        const marks = lineMarks(item.text, next, reveal);
        next += cardWords(item.text).length;
        return marks.length === 0 ? item : { ...item, highlights: marks };
      });
    },
  };
}
