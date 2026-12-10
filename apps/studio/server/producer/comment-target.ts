// Turns a comment target into the words and source times it covers, and names its plan item.
import type { CommentContext, CommentTarget } from './edit-agent.port.js';

export interface Span {
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
}

type Words = CommentContext['words'];

/** The words a target covers; an item covers the words that overlap its time range. */
export function spanOf(target: CommentTarget, words: Words): Span | undefined {
  if (target.kind === 'words') {
    const first = words[target.startWord];
    const last = words[target.endWord];
    if (first === undefined || last === undefined) return undefined;
    return { ...target, startMs: first.range.startMs, endMs: last.range.endMs };
  }
  const inside = words
    .map((w, i) => ({ w, i }))
    .filter(({ w }) => w.range.endMs > target.startMs && w.range.startMs < target.endMs);
  const first = inside[0];
  const last = inside.at(-1);
  if (first === undefined || last === undefined) {
    return { startWord: -1, endWord: -1, startMs: target.startMs, endMs: target.endMs };
  }
  return { startWord: first.i, endWord: last.i, startMs: target.startMs, endMs: target.endMs };
}

export function spanText(span: Span, words: Words): string {
  return words
    .slice(span.startWord, span.endWord + 1)
    .map((w) => w.text)
    .join(' ');
}

export type ItemKind =
  'cut' | 'visual' | 'sfx' | 'camera' | 'featured' | 'hook' | 'grade' | 'music' | 'other';

const KINDS: readonly [RegExp, ItemKind][] = [
  [/^cuts\[/, 'cut'],
  [/^visuals\[/, 'visual'],
  [/^audio\.sfx\[/, 'sfx'],
  [/^camera\.moves\[/, 'camera'],
  [/^style\.slots\.featured\[/, 'featured'],
  [/^style\.slots\.hook$/, 'hook'],
  [/^grade/, 'grade'],
  [/^audio\.music$/, 'music'],
];

export function itemKind(target: CommentTarget): ItemKind | undefined {
  if (target.kind !== 'item') return undefined;
  return KINDS.find(([pattern]) => pattern.test(target.path))?.[1] ?? 'other';
}

/** `visuals[3]` → 3. */
export function itemIndex(target: CommentTarget): number {
  if (target.kind !== 'item') return -1;
  const match = /\[(\d+)\]$/.exec(target.path);
  return match === null ? -1 : Number(match[1]);
}
