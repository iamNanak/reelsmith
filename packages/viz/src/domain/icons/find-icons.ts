import { EMOJI_TABLE, GLUE_WORDS } from '../emoji-keywords.js';
import { ICON_PICKS } from './icon-picks.js';
import { iconNames, currentIconName, iconTags } from './lucide-icons.js';

/** One suggested Lucide icon: its glyph string for a visual, and a few of its search tags. */
export interface IconMatch {
  readonly name: string;
  /** `icon:<name>`, the exact text for a visual's glyph field. */
  readonly glyph: string;
  /** The icon's first five tags. */
  readonly tags: readonly string[];
}

/** Glue words that are still things an icon can show (a clock, a briefcase). */
const ICON_WORDS = new Set(['time', 'work']);
const GLUE = new Set(GLUE_WORDS.filter((word) => !ICON_WORDS.has(word)));
const MAX_EMOJIS = 3;
const SHOWN_TAGS = 5;

/** Lowercase words of a query, without filler words. */
function queryWords(query: string): string[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return words.filter((word) => word.length >= 2 && !GLUE.has(word));
}

/** A search word: the user's own (weight 2, prefix matches count) or borrowed (weight 1). */
interface Term {
  readonly weight: number;
  readonly prefix: boolean;
}
type Terms = ReadonlyMap<string, Term>;

const PICK_BOOST = 1000;
const PICK_STEP = 10;

function scoreIcon(name: string, tags: readonly string[], terms: Terms): number {
  const parts = name.split('-');
  let score = 0;
  for (const [word, { weight, prefix }] of terms) {
    let points = 0;
    if (name === word) {
      points += 100;
    } else if (parts.includes(word)) {
      points += 40;
    }
    if (tags.includes(word)) {
      points += 20;
    } else if (prefix && word.length >= 3 && tags.some((tag) => tag.startsWith(word))) {
      points += 5;
    }
    score += points * weight;
  }
  return score;
}

function matchesAnything(word: string): boolean {
  const own: Terms = new Map([[word, { weight: 2, prefix: true }]]);
  return iconNames().some((name) => scoreIcon(name, iconTags(name), own) > 0);
}

/**
 * The user's words, plus (for a word that matches no icon by itself) the other words of each
 * emoji row that lists it: `paisa` has no icon, so it borrows `money cash ...` from the money bag.
 */
function expand(words: readonly string[]): Terms {
  const terms = new Map<string, Term>();
  for (const word of words) {
    terms.set(word, { weight: 2, prefix: true });
  }
  for (const word of words.filter((w) => !matchesAnything(w))) {
    const borrowed = EMOJI_TABLE.filter((r) => r.words.includes(word)).flatMap((r) => r.words);
    for (const other of borrowed) {
      if (!terms.has(other)) terms.set(other, { weight: 1, prefix: false });
    }
  }
  return terms;
}

/** A fixed boost for icons picked for an emoji row that lists one of the words. */
function pickBoost(name: string, words: readonly string[]): number {
  let boost = 0;
  for (const emojiRow of EMOJI_TABLE) {
    const picks = ICON_PICKS[emojiRow.emoji];
    const at = picks?.indexOf(name) ?? -1;
    if (at >= 0 && words.some((w) => emojiRow.words.includes(w))) {
      boost = Math.max(boost, PICK_BOOST - at * PICK_STEP);
    }
  }
  return boost;
}

/** `1f4b0` or `1f468_200d_1f4bb` → the emoji character(s). */
function emojiChars(code: string): string {
  return code
    .split('_')
    .map((hex) => String.fromCodePoint(parseInt(hex, 16)))
    .join('');
}

/** Up to three emoji whose trigger words (first) or name match a query word. */
function matchEmojis(words: readonly string[]): string[] {
  const byWord = EMOJI_TABLE.filter((r) => words.some((word) => r.words.includes(word)));
  const byName = EMOJI_TABLE.filter(
    (r) => !byWord.includes(r) && words.some((word) => r.name.split(' ').includes(word)),
  );
  return [...byWord, ...byName].slice(0, MAX_EMOJIS).map((r) => `emoji:${emojiChars(r.emoji)}`);
}

interface Scored {
  readonly name: string;
  readonly tags: readonly string[];
  readonly score: number;
}

/**
 * Every icon that scores above 0 (or is picked for the word), best first, one per shape.
 * Aliases are scored too (so `home` still finds the house) but the result carries the
 * current name and its tags. Ties go to the shorter name, then A-Z.
 */
function rank(words: readonly string[]): Scored[] {
  const terms = expand(words);
  const best = new Map<string, number>();
  for (const name of iconNames()) {
    const score = scoreIcon(name, iconTags(name), terms) + pickBoost(name, words);
    const current = currentIconName(name) ?? name;
    if (score > (best.get(current) ?? 0)) {
      best.set(current, score);
    }
  }
  return [...best]
    .map(([name, score]) => ({ name, tags: iconTags(name), score }))
    .sort(
      (a, b) => b.score - a.score || a.name.length - b.name.length || (a.name < b.name ? -1 : 1),
    );
}

/**
 * The best icons for the whole query, then (for a phrase) the best of each single word in
 * turn, so "time is money" shows clocks as well as banknotes instead of ten money icons.
 */
function pick(words: readonly string[], limit: number): Scored[] {
  const overall = rank(words);
  if (words.length < 2) {
    return overall.slice(0, limit);
  }
  const chosen = overall.slice(0, Math.ceil(limit / 2));
  const lists = words.map((word) => rank([word]));
  for (let depth = 0; chosen.length < limit && lists.some((l) => depth < l.length); depth += 1) {
    for (const list of lists) {
      const next = list[depth];
      if (
        next !== undefined &&
        chosen.length < limit &&
        !chosen.some((c) => c.name === next.name)
      ) {
        chosen.push(next);
      }
    }
  }
  return chosen;
}

/**
 * Lucide icons and emoji for a plain-words query, best first. Scores each icon's name and tags
 * against the query words (and the English words of any emoji row that lists them, so a
 * Hinglish word finds icons too); an icon that matches nothing is never returned.
 */
export function findIcons(
  query: string,
  limit = 6,
): { icons: readonly IconMatch[]; emojis: readonly string[] } {
  const words = queryWords(query);
  const icons = pick(words, limit).map(({ name, tags }) => ({
    name,
    glyph: `icon:${name}`,
    tags: tags.slice(0, SHOWN_TAGS),
  }));
  return { icons, emojis: matchEmojis(words) };
}
