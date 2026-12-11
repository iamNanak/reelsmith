/**
 * The passage a receipt card quotes: the sentence of the story that best matches the line the
 * speaker says, else the lead's opening. Always the page's own words, cut only at the ends.
 */

/**
 * The start of a real text, cut at a word with "…" when it is longer than `max`: an excerpt
 * of the source's own words, never a paraphrase.
 */
export function excerpt(text: string, max: number): string {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > max * 0.6 ? cut.slice(0, atWord) : cut).replace(/[\s,;:.]+$/u, '')}…`;
}

const STOPWORDS = new Set(
  'a an and are as at be but by for from had has have he her his i in is it its me my of on or our she so that the their them they this to was we were what with you'.split(
    ' ',
  ),
);

/** Letters and digits only, lower case; "1.41" and "1,41" both "141". */
function key(word: string): string {
  return word
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function contentKeys(text: string): Set<string> {
  const keys = text.split(/\s+/u).map(key);
  return new Set(keys.filter((k) => k.length > 1 && !STOPWORDS.has(k)));
}

/** Shared content words, numbers counted twice: they pin a claim to its sentence. */
function overlap(line: ReadonlySet<string>, sentence: string): number {
  let score = 0;
  for (const k of contentKeys(sentence)) if (line.has(k)) score += /\d/u.test(k) ? 2 : 1;
  return score;
}

/** Sentences as written, split after . ! ? before a capital, digit or quote. */
export function sentences(passage: string): string[] {
  return passage
    .split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?[\p{Lu}\p{N}])/u)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

interface Found {
  readonly passage: number;
  readonly sentence: number;
  readonly score: number;
}

function bestSentence(passages: readonly string[][], line: ReadonlySet<string>): Found {
  let best: Found = { passage: 0, sentence: 0, score: 0 };
  passages.forEach((list, passage) => {
    list.forEach((text, sentence) => {
      const score = overlap(line, text);
      if (score > best.score) best = { passage, sentence, score };
    });
  });
  return best;
}

/** The sentence, with the ones after it in its paragraph while they fit `max`. */
function grow(list: readonly string[], from: number, max: number): string {
  let text = list[from] ?? '';
  for (let next = from + 1; next < list.length; next += 1) {
    const longer = `${text} ${list[next] ?? ''}`;
    if (longer.length > max) break;
    text = longer;
  }
  return text;
}

/** How many of the words from `from` on, within `room` chars, the line reads. */
function hitsFrom(
  words: readonly string[],
  line: ReadonlySet<string>,
  at: { from: number; room: number },
): number {
  let length = -1;
  let hits = 0;
  for (const word of words.slice(at.from)) {
    length += 1 + word.length;
    if (length > at.room) break;
    if (line.has(key(word))) hits += 1;
  }
  return hits;
}

/**
 * A sentence too long for `max`: the earliest stretch holding the most words the line reads,
 * with "…" where it is cut.
 */
function around(text: string, line: ReadonlySet<string>, max: number): string {
  if (text.length <= max) return text;
  const words = text.split(' ');
  let best = { from: 0, hits: -1 };
  for (let from = 0; from < words.length; from += 1) {
    const hits = hitsFrom(words, line, { from, room: max - 2 });
    if (hits > best.hits) best = { from, hits };
  }
  // Start one word before the first word read, so the cut never leaves a stray fragment first.
  const firstHit = words.findIndex((w, i) => i >= best.from && line.has(key(w)));
  const from = Math.max(best.from, firstHit - 1);
  if (from === 0) return excerpt(text, max);
  return `…${excerpt(words.slice(from).join(' '), max - 1)}`;
}

const SHORT = 80;

/** At least this much in common before a sentence counts as the one the line reads. */
const LEAST_OVERLAP = 2;

/**
 * The excerpt for a card, at most `max` chars: the best-matching sentence of `passages` for the
 * spoken `line` (with the sentences after it while they fit), else the lead's opening sentences.
 * Undefined when there are no passages.
 */
export function pickExcerpt(
  passages: readonly string[],
  line: string,
  max: number,
): string | undefined {
  if (passages.length === 0) return undefined;
  const split = passages.map(sentences);
  const words = contentKeys(line);
  const best = bestSentence(split, words);
  if (best.score < LEAST_OVERLAP) return excerpt(grow(split[0] ?? [], 0, max), max);
  const list = split[best.passage] ?? [];
  const sentence = list[best.sentence] ?? '';
  // A short sentence alone reads as a fragment; the next one gives it context.
  const text = sentence.length < SHORT ? grow(list, best.sentence, max) : sentence;
  return around(text, words, max);
}
