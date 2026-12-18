import { EMOJI_TABLE, GLUE_WORDS } from '../emoji-keywords.js';
import { iconNames, iconTags } from './lucide-icons.js';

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
  return words.filter((word) => word !== '' && !GLUE.has(word));
}

/** A word's weight: the user's own words count double the ones borrowed from emoji rows. */
type Weighted = ReadonlyMap<string, number>;

/** Every query word, plus the other words of each emoji row that lists it (`paisa` → `money`). */
function expand(words: readonly string[]): Weighted {
  const weights = new Map<string, number>();
  for (const word of words) {
    weights.set(word, 2);
  }
  for (const word of words) {
    for (const emojiRow of EMOJI_TABLE) {
      if (!emojiRow.words.includes(word)) {
        continue;
      }
      for (const other of emojiRow.words) {
        weights.set(other, Math.max(weights.get(other) ?? 0, 1));
      }
    }
  }
  return weights;
}

function scoreIcon(name: string, tags: readonly string[], weights: Weighted): number {
  const parts = name.split('-');
  let score = 0;
  for (const [word, weight] of weights) {
    let points = 0;
    if (name === word) {
      points += 100;
    } else if (parts.includes(word)) {
      points += 40;
    }
    if (tags.includes(word)) {
      points += 20;
    } else if (word.length >= 3 && tags.some((tag) => tag.startsWith(word))) {
      points += 5;
    }
    score += points * weight;
  }
  return score;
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

/** Every icon that scores above 0 for these weights, best first (ties: shorter, then A-Z). */
function rank(weights: Weighted): Scored[] {
  const scored: Scored[] = [];
  for (const name of iconNames()) {
    const tags = iconTags(name);
    const score = scoreIcon(name, tags, weights);
    if (score > 0) {
      scored.push({ name, tags, score });
    }
  }
  return scored.sort(
    (a, b) => b.score - a.score || a.name.length - b.name.length || (a.name < b.name ? -1 : 1),
  );
}

/**
 * The best icons for the whole query, then (for a phrase) the best of each single word in
 * turn, so "time is money" shows clocks as well as banknotes instead of ten money icons.
 */
function pick(words: readonly string[], limit: number): Scored[] {
  const overall = rank(expand(words));
  if (words.length < 2) {
    return overall.slice(0, limit);
  }
  const chosen = overall.slice(0, Math.ceil(limit / 2));
  const lists = words.map((word) => rank(expand([word])));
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
