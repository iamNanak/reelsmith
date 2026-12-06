/**
 * One whisper token as raw bytes. Multi-byte characters (Devanagari, emoji) are often split
 * across tokens, so text is only decoded once a whole word's bytes are joined.
 */
export interface RawToken {
  readonly bytes: Uint8Array;
  readonly startMs: number;
  readonly endMs: number;
  /** Token time from whisper's DTW alignment, when it was run. */
  readonly dtwMs?: number;
  /** Token probability, 0..1. */
  readonly p: number;
}

/** A word before normalisation: times may still be zero-length or overlap. */
export interface RawWord {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly confidence: number;
}

export interface TokensToWordsOptions {
  /** 'dtw' starts each word at its first token's DTW time when present. */
  readonly timing?: 'offsets' | 'dtw';
}

const SPACE = 0x20;
const SPECIAL = /^(\[_[A-Z0-9_]+\]|<\|[^|]*\|>)$/;
const HAS_WORD_CHARACTER = /[\p{L}\p{N}]/u;
const decoder = new TextDecoder('utf-8');

function isSpecial(token: RawToken): boolean {
  return SPECIAL.test(decoder.decode(token.bytes));
}

/** Groups tokens into words (a leading space starts a new word) and decodes each word. */
export function tokensToWords(
  tokens: readonly RawToken[],
  options: TokensToWordsOptions = {},
): RawWord[] {
  const groups = groupTokens(tokens.filter((token) => !isSpecial(token)));
  const words: RawWord[] = [];
  for (const group of groups) {
    const word = toWord(group, options.timing ?? 'offsets');
    if (HAS_WORD_CHARACTER.test(word.text)) {
      words.push(word);
      continue;
    }
    const previous = words.at(-1);
    if (previous !== undefined && word.text !== '') {
      words[words.length - 1] = { ...previous, text: previous.text + word.text };
    }
  }
  return words;
}

function groupTokens(tokens: readonly RawToken[]): RawToken[][] {
  const groups: RawToken[][] = [];
  for (const token of tokens) {
    const current = groups.at(-1);
    if (current === undefined || token.bytes[0] === SPACE) {
      groups.push([token]);
    } else {
      current.push(token);
    }
  }
  return groups;
}

function toWord(group: readonly RawToken[], timing: 'offsets' | 'dtw'): RawWord {
  const first = group[0];
  const last = group.at(-1);
  if (first === undefined || last === undefined) {
    throw new Error('toWord needs at least one token');
  }
  const text = decoder.decode(joinBytes(group)).trim();
  const dtwStart = timing === 'dtw' ? first.dtwMs : undefined;
  const startMs = dtwStart ?? first.startMs;
  const meanP = group.reduce((sum, token) => sum + token.p, 0) / group.length;
  return {
    text,
    startMs,
    endMs: Math.max(startMs, last.endMs),
    confidence: Math.min(1, Math.max(0, meanP)),
  };
}

function joinBytes(group: readonly RawToken[]): Uint8Array {
  const total = group.reduce((sum, token) => sum + token.bytes.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const token of group) {
    joined.set(token.bytes, offset);
    offset += token.bytes.length;
  }
  return joined;
}
