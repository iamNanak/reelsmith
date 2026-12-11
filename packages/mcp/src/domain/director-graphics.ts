import type { TranscriptWord } from '@reelsmith/schema';
import type { BeatIdea } from './director-types.js';
import { bareWord, cleanWord, endsSentence, isContentWord, isGlueWord } from './word-kinds.js';

/** A span viz found for a data visual (shaped after viz `VisualMoment`). */
export interface GraphicMoment {
  readonly startWord: number;
  readonly endWord: number;
  readonly kind: string;
  readonly template: string;
  readonly text: string;
  readonly numbers?: readonly number[];
}

/** One line's words (output times, transcript `i`) and what the plan says about them. */
export interface LineInput {
  readonly words: readonly TranscriptWord[];
  readonly emphasis: ReadonlySet<number>;
  /** captions.replace spellings, applied to anything shown. */
  readonly fix: (text: string) => string;
}

const SINGLE_NUMBER = new Set(['number', 'percent', 'multiplier']);
const CLAUSE_END = /[,;:—–]$/u;
const LIST_ITEM_CHARS = 28;
const KEY_WORD_CHARS = 24;

function unitOf(moment: GraphicMoment): string | undefined {
  if (moment.kind === 'percent') return '%';
  if (moment.kind === 'multiplier') return 'x';
  return moment.text.includes('$') ? '$' : undefined;
}

/** Words of `words` from `from` up to the end of their clause, at most `max`. */
function clauseFrom(words: readonly TranscriptWord[], from: number, max: number): string[] {
  const taken: string[] = [];
  for (const word of words.slice(from)) {
    if (taken.length >= max) break;
    if (taken.length > 0 || !isGlueWord(word.text)) taken.push(cleanWord(word.text));
    if (endsSentence(word.text) || CLAUSE_END.test(word.text)) break;
  }
  return taken;
}

function dropTrailingGlue(parts: string[]): string[] {
  const out = [...parts];
  while (out.length > 1 && isGlueWord(out.at(-1) ?? '')) out.pop();
  return out;
}

/** Up to three words after the number, in its clause, with a hyphen suffix ("100-minute"). */
function numberLabel(line: LineInput, at: number): string | undefined {
  const pos = line.words.findIndex((w) => w.i === at);
  const own = cleanWord(line.words[pos]?.text ?? '');
  const suffix = /-(\p{L}+)$/u.exec(own)?.[1];
  const head = suffix === undefined ? [] : [suffix];
  const parts = dropTrailingGlue([...head, ...clauseFrom(line.words, pos + 1, 3 - head.length)]);
  const label = line.fix(parts.filter((part) => !isGlueWord(part) || parts.length > 1).join(' '));
  return label.length >= 2 && label.length <= 40 ? label : undefined;
}

/** The word holding the moment's first number. */
function numberWord(line: LineInput, moment: GraphicMoment): number {
  const inSpan = line.words.filter((w) => w.i >= moment.startWord && w.i <= moment.endWord);
  return (inSpan.find((w) => /\p{Nd}/u.test(w.text)) ?? inSpan[0])?.i ?? moment.startWord;
}

function counterIdea(line: LineInput, moment: GraphicMoment, value: number): BeatIdea {
  const at = numberWord(line, moment);
  const label = numberLabel(line, at);
  const unit = unitOf(moment);
  const data = label === undefined ? undefined : { value, label, ...(unit ? { unit } : {}) };
  return {
    route: 'own-graphic',
    treatment: 'overlay',
    template: 'stat-counter',
    layout: 'lower-plate',
    startWord: moment.startWord,
    endWord: Math.max(moment.endWord, line.words.at(-1)?.i ?? moment.endWord),
    ...(data === undefined ? { needs: 'a short label for the number, from the words' } : { data }),
    onScreen: `the number ${String(value)}${unit ?? ''} counting up${label ? `, "${label}"` : ''}`,
    why: 'a key number the speaker says: worth seeing while they talk',
    timing: {
      kind: 'sync',
      word: at,
      note: `lands on "${cleanWord(line.words.find((w) => w.i === at)?.text ?? '')}"`,
    },
    score: 4,
  };
}

function diagramIdea(moment: GraphicMoment): BeatIdea {
  return {
    route: 'own-graphic',
    treatment: 'cover',
    template: moment.template,
    layout: 'full-screen',
    startWord: moment.startWord,
    endWord: moment.endWord,
    needs: `${moment.template} data from the words "${moment.text}" (numbers and labels as spoken)`,
    onScreen: `${moment.template} of "${moment.text}"`,
    why: `${moment.kind}: better shown than said`,
    timing: { kind: 'lead', note: 'structure enters 6 frames early; values land on their words' },
    score: moment.kind === 'steps' ? 5 : 4,
  };
}

const DIGITS = /^\$?(\d+(?:\.\d+)?)(%|x)?(?:-\p{L}+)?$/u;
const UNIT_KINDS: Readonly<Record<string, string>> = { '%': 'percent', x: 'multiplier' };

function digitMoment(word: TranscriptWord): GraphicMoment[] {
  const match = DIGITS.exec(cleanWord(word.text));
  if (match === null) return [];
  const value = Number(match[1]);
  if (!Number.isFinite(value) || (value >= 1900 && value <= 2100)) return [];
  const kind = UNIT_KINDS[match[2] ?? ''] ?? 'number';
  const base = { startWord: word.i, endWord: word.i, text: word.text };
  return [{ ...base, kind, template: 'stat-counter', numbers: [value] }];
}

/** Plain spoken numbers viz leaves out ("15 image references"); never years or "Q4". */
export function spokenDigits(words: readonly TranscriptWord[]): GraphicMoment[] {
  return words.flatMap(digitMoment);
}

/** A data visual for each moment viz found in the line: a counter, or a cover chart. */
export function momentIdeas(line: LineInput, moments: readonly GraphicMoment[]): BeatIdea[] {
  return moments.map((m) => {
    const value = m.numbers?.[0];
    return SINGLE_NUMBER.has(m.kind) && value !== undefined
      ? counterIdea(line, m, value)
      : diagramIdea(m);
  });
}

interface Item {
  readonly head: number;
  readonly text: string;
}

/** The words after a list head, up to its clause end, the next head or the item length. */
/** A cut-off item must not end mid-phrase ("light that shifts between" of "between cuts"). */
const PREPOSITIONS = new Set([
  'about',
  'across',
  'after',
  'around',
  'at',
  'before',
  'between',
  'by',
  'for',
  'from',
  'in',
  'into',
  'of',
  'on',
  'over',
  'through',
  'to',
  'under',
  'with',
  'within',
  'without',
]);

function itemAfter(words: readonly TranscriptWord[], k: number, head: string): string[] {
  const taken: string[] = [];
  let cut = false;
  for (const word of words.slice(k + 1)) {
    const next = cleanWord(word.text);
    if (bareWord(next) === head) break;
    cut = [...taken, next].join(' ').length > LIST_ITEM_CHARS;
    if (cut) break;
    taken.push(next);
    if (CLAUSE_END.test(word.text) || endsSentence(word.text)) break;
  }
  while (cut && taken.length > 1 && PREPOSITIONS.has(bareWord(taken.at(-1) ?? ''))) taken.pop();
  return dropTrailingGlue(taken);
}

/** The words after each "every"/"each"/"no" that opens a clause, up to the clause end. */
function headedItems(line: LineInput, head: string): Item[] {
  return line.words.flatMap((word, k) => {
    if (bareWord(word.text) !== head) return [];
    const taken = itemAfter(line.words, k, head);
    return taken.length === 0 ? [] : [{ head: word.i, text: line.fix(taken.join(' ')) }];
  });
}

/** A cover's first frame comes this early (viz's lead). */
const COVER_LEAD_MS = 200;
/** Longer than this with one item alone on a cover reads as an empty card: use a split. */
const LONE_ITEM_MAX_MS = 1_800;

/** How long the first item would sit alone on a cover: from its first frame to item 2's word. */
function loneFirstMs(line: LineInput, items: readonly Item[]): number {
  const startOf = (i: number | undefined) => line.words.find((w) => w.i === i)?.range.startMs ?? 0;
  const second = items[1] === undefined ? undefined : items[1].head + 1;
  return startOf(second) - (startOf(items[0]?.head) - COVER_LEAD_MS);
}

function listShape(line: LineInput, items: readonly Item[]) {
  if (loneFirstMs(line, items) <= LONE_ITEM_MAX_MS)
    return { treatment: 'cover', layout: 'full-screen', far: '' } as const;
  const far = '; the items are spoken far apart, so a split keeps the speaker in view between them';
  return { treatment: 'split', layout: 'split', far } as const;
}

/** "Every continuity slip, every light that shifts, every lens…": the speaker's own list. */
export function listIdea(line: LineInput): BeatIdea | undefined {
  const heads = ['every', 'each', 'no'];
  for (const head of heads) {
    const items = headedItems(line, head);
    if (items.length < 3) continue;
    const shown = items.slice(0, 4);
    const shape = listShape(line, shown);
    return {
      route: 'own-graphic',
      treatment: shape.treatment,
      template: 'short-list',
      layout: shape.layout,
      startWord: shown[0]?.head ?? 0,
      endWord: line.words.at(-1)?.i ?? 0,
      data: { items: shown.map((item) => item.text) },
      onScreen: `a list building item by item: ${shown.map((i) => `"${i.text}"`).join(', ')}`,
      why: `three or more parts ("${head} …"): a list reads faster than a face${shape.far}`,
      timing: { kind: 'lead', note: 'each item lands as it is said' },
      score: 5,
    };
  }
  return undefined;
}

const REVEAL = new Set(['but', 'not', 'no', 'never', 'actually', 'only', 'instead', 'yet']);

function keyWordAt(line: LineInput): number | undefined {
  const words = line.words;
  const stressed = words.find((w) => line.emphasis.has(w.i) && isContentWord(w));
  if (stressed !== undefined) return words.indexOf(stressed);
  const content = words.filter((w) => isContentWord(w) && bareWord(w.text).length >= 5);
  const longest = content.sort((a, b) => bareWord(b.text).length - bareWord(a.text).length)[0];
  return longest === undefined ? undefined : words.indexOf(longest);
}

const DENIALS = new Set(['no', 'not', 'never']);

/** The phrase on screen: a negation keeps its next words ("No digital replicas"). */
function keyPhrase(line: LineInput, pos: number): { start: number; text: string } {
  const words = line.words;
  const from = DENIALS.has(bareWord(words[0]?.text ?? '')) ? 0 : pos;
  const parts: string[] = [];
  for (const word of words.slice(from, Math.max(from, pos) + 1)) {
    const next = cleanWord(word.text);
    if (parts.length >= 3 || [...parts, next].join(' ').length > KEY_WORD_CHARS) break;
    parts.push(next);
  }
  return { start: from, text: line.fix(parts.join(' ')) };
}

/** One key word or phrase of the line, in the speaker's words; a reveal waits for its word. */
export function keyWordIdea(line: LineInput): BeatIdea | undefined {
  const pos = keyWordAt(line);
  if (pos === undefined) return undefined;
  const phrase = keyPhrase(line, pos);
  const start = line.words[phrase.start];
  if (start === undefined || phrase.text === '') return undefined;
  const revealed = line.words.slice(0, phrase.start).some((w) => REVEAL.has(bareWord(w.text)));
  const note = `"${phrase.text}" appears on its word`;
  const denial = REVEAL.has(bareWord(start.text));
  return {
    route: 'own-graphic',
    treatment: 'overlay',
    template: 'key-word',
    layout: 'lower-plate',
    startWord: start.i,
    endWord: line.words.at(-1)?.i ?? start.i,
    data: { word: phrase.text },
    onScreen: `the key words "${phrase.text}"`,
    why: denial ? 'a denial: the words are the point, not a picture' : 'one word carries the line',
    timing: revealed
      ? { kind: 'reveal', word: start.i, note: `waits for the reveal: ${note}` }
      : { kind: 'sync', word: start.i, note },
    score: denial ? 3 : 1,
  };
}
