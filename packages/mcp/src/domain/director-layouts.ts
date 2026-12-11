import type { TranscriptWord } from '@reelsmith/schema';
import type { LineInput } from './director-graphics.js';
import type { BeatIdea } from './director-types.js';
import { bareWord, cleanWord } from './word-kinds.js';

/**
 * The reference-reel ideas: an opening split for the first line, a picture sequence on a big
 * count, a math stage on a sum the speaker works out aloud.
 */

/** Words that say "a lot of": a run of pictures shows the many instead of one. */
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
/** A sequence holds 3 pictures of 0.6 s or more; the opening split changes its top by 2 s. */
const SEQUENCE_MAX_MS = 3_000;
const SEQUENCE_PICTURES = 3;
const OPENER_MAX_MS = 4_000;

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
      'the sum building line by line in large dark type on white, the result marked in yellow',
    why: `a sum worked out aloud ("${bareWord(cue.text)}"): seeing the steps lands the result`,
    timing: { kind: 'sync', word: cue.i, note: 'each line appears on its first spoken word' },
    score: 5,
  };
}

/** "with 1.2 million images": pictures one at a time say "many" better than one. */
export function sequenceIdea(line: LineInput, query: string | undefined): BeatIdea | undefined {
  const at = line.words.findIndex((w) => BIG_COUNTS.has(bareWord(w.text)));
  const count = line.words[at];
  if (count === undefined) return undefined;
  const from = Math.max(0, at - 1);
  const start = line.words[from] ?? count;
  const shots = query ?? line.fix(cleanWord(line.words[at + 1]?.text ?? count.text));
  return {
    route: 'stock',
    treatment: 'cover',
    template: 'sequence',
    layout: 'full-screen',
    broll: { layout: 'sequence', pictures: SEQUENCE_PICTURES },
    startWord: start.i,
    endWord: endWithin(line.words, from, SEQUENCE_MAX_MS),
    query: shots,
    needs: `${String(SEQUENCE_PICTURES)} sharp, different pictures of ${shots} (your B-roll folder, then CC0), shown one at a time`,
    onScreen: `${shots}, one picture at a time, full width on white`,
    why: `"${bareWord(count.text)}": a run of pictures shows the scale`,
    timing: { kind: 'sync', word: count.i, note: `starts on "${cleanWord(count.text)}"` },
    score: 4,
  };
}

/** The opening line: the most striking picture on top, the speaker below; the top changes by 2 s. */
export function openerIdea(line: LineInput, query: string | undefined): BeatIdea | undefined {
  const first = line.words[0];
  if (query === undefined || first === undefined) return undefined;
  return {
    route: 'stock',
    treatment: 'split',
    template: 'split-top',
    layout: 'split',
    broll: { layout: 'split-top', pictures: 2 },
    startWord: first.i,
    endWord: endWithin(line.words, 0, OPENER_MAX_MS),
    query,
    needs: `2 striking pictures of ${query} for the top half; the second takes over by 2 s`,
    onScreen: `${query} in the top half, the speaker in the bottom half`,
    why: 'the hook: the most striking picture with the speaker in view, changing by 2 s',
    timing: { kind: 'sync', word: first.i, note: 'cuts in on the first word' },
    score: 4,
  };
}
