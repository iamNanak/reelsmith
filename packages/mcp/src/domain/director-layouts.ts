import type { TranscriptWord } from '@reelsmith/schema';
import type { LineInput } from './director-graphics.js';
import type { BeatIdea } from './director-types.js';
import { bareWord, cleanWord } from './word-kinds.js';

/**
 * The reference-reel ideas: a sandwich for the opening line, a montage grid on a big count, a
 * math stage on a sum the speaker works out aloud.
 */

/** Words that say "a lot of": the grid shows the many instead of one picture. */
const BIG_COUNTS = new Set([
  'million',
  'millions',
  'billion',
  'billions',
  'thousand',
  'thousands',
  'hundreds',
  'lakh',
  'crore',
  'countless',
  'dozens',
]);
/** Words of a sum worked out aloud. */
const SUM_CUES = new Set(['divided', 'divide', 'times', 'multiplied', 'per', 'equals', 'minus']);
/** The grid bursts for 1.5–3 s; the sandwich holds the opening 2–3 s. */
const BURST_MAX_MS = 2_800;
const OPENER_MAX_MS = 3_000;

const hasDigit = (word: TranscriptWord) => /\p{Nd}/u.test(word.text);

/** The last word of `words` from `from` that ends within `maxMs` of its start. */
function endWithin(words: readonly TranscriptWord[], from: number, maxMs: number): number {
  const first = words[from];
  if (first === undefined) return 0;
  const inside = words.slice(from).filter((w) => w.range.endMs - first.range.startMs <= maxMs);
  return (inside.at(-1) ?? first).i;
}

/** "1.2 million images divided by 6,000 seconds": two numbers and a sum word. */
export function mathIdea(line: LineInput): BeatIdea | undefined {
  const numbers = line.words.filter(hasDigit);
  const cue = line.words.find((w) => SUM_CUES.has(bareWord(w.text)));
  const first = line.words[0];
  if (numbers.length < 2 || cue === undefined || first === undefined) return undefined;
  const said = line.fix(line.words.map((w) => cleanWord(w.text)).join(' '));
  return {
    route: 'own-graphic',
    treatment: 'cover',
    template: 'math-stage',
    layout: 'full-screen',
    startWord: first.i,
    endWord: line.words.at(-1)?.i ?? first.i,
    needs: `math-stage lines from the words "${said}": 2–4 lines, the result last, each starting with a word the speaker says`,
    onScreen:
      'the sum building line by line over the blurred speaker, the result in the accent colour',
    why: `a sum worked out aloud ("${bareWord(cue.text)}"): seeing the steps lands the result`,
    timing: { kind: 'sync', word: cue.i, note: 'each line appears on its first spoken word' },
    score: 5,
  };
}

/** "with 1.2 million images": a fast montage of many shots says "many" better than one. */
export function gridIdea(line: LineInput, query: string | undefined): BeatIdea | undefined {
  const at = line.words.findIndex((w) => BIG_COUNTS.has(bareWord(w.text)));
  const count = line.words[at];
  if (count === undefined) return undefined;
  const from = Math.max(0, at - 1);
  const start = line.words[from] ?? count;
  const shots = query ?? line.fix(cleanWord(line.words[at + 1]?.text ?? count.text));
  return {
    route: 'stock',
    treatment: 'cover',
    template: 'grid',
    layout: 'full-screen',
    broll: { layout: 'grid', pictures: 4 },
    startWord: start.i,
    endWord: endWithin(line.words, from, BURST_MAX_MS),
    query: shots,
    needs: `4–12 shots of ${shots} (your B-roll folder, then CC0): they swap every 0.25 s in a 2×2 grid`,
    onScreen: `a 2×2 montage of ${shots}, the shots swapping every 0.25 s`,
    why: `"${bareWord(count.text)}": many quick shots show the scale`,
    timing: { kind: 'sync', word: count.i, note: `bursts on "${cleanWord(count.text)}"` },
    score: 4,
  };
}

/** The opening line: a picture above and below the speaker, who stays in view. */
export function sandwichIdea(line: LineInput, query: string | undefined): BeatIdea | undefined {
  const first = line.words[0];
  if (query === undefined || first === undefined) return undefined;
  return {
    route: 'stock',
    treatment: 'split',
    template: 'sandwich',
    layout: 'split',
    broll: { layout: 'sandwich', pictures: 2 },
    startWord: first.i,
    endWord: endWithin(line.words, 0, OPENER_MAX_MS),
    query,
    needs: `2 pictures of ${query}: one above the speaker, one below`,
    onScreen: `${query} above and below the speaker, who stays in the middle band`,
    why: 'the hook: the speaker in view with the subject framed around them',
    timing: { kind: 'sync', word: first.i, note: 'cuts in on the first word' },
    score: 4,
  };
}
