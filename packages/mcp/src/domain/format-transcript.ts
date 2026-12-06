import type { TranscriptWord } from '@reelsmith/schema';

/** A page of transcript sized to fit an agent's context comfortably. */
export interface TranscriptPage {
  readonly text: string;
  /** 1-based. */
  readonly page: number;
  readonly pageCount: number;
}

export const PAGE_TOKEN_BUDGET = 8_000;
const WORDS_PER_LINE = 12;
const LINE_BREAK_GAP_MS = 1_000;
const DEVANAGARI = /\p{Script=Devanagari}/u;

/**
 * Rough token count: about 3 characters per token for Latin text, but tokenizers split
 * Devanagari into roughly one token per character, so those count one each.
 */
export function estimateTokens(text: string): number {
  let devanagari = 0;
  let other = 0;
  for (const char of text) {
    if (DEVANAGARI.test(char)) {
      devanagari += 1;
    } else {
      other += 1;
    }
  }
  return devanagari + Math.ceil(other / 3);
}

/**
 * Compact numbered transcript, one line per phrase: `[0.4s] 0:Nobody 1:tells 2:~um`.
 * The number before each word is its index for plan anchors; `~` marks a filler. A new line
 * starts after a pause of 1 s or 12 words, and the timestamp is the line's first word start.
 */
export function transcriptLines(words: readonly TranscriptWord[]): string[] {
  const lines: string[] = [];
  let current: string[] = [];
  let previous: TranscriptWord | undefined;
  for (const word of words) {
    const pause =
      previous !== undefined && word.range.startMs - previous.range.endMs >= LINE_BREAK_GAP_MS;
    if (current.length >= WORDS_PER_LINE || pause) {
      lines.push(current.join(' '));
      current = [];
    }
    if (current.length === 0) {
      current.push(`[${(word.range.startMs / 1000).toFixed(1)}s]`);
    }
    current.push(`${String(word.i)}:${word.filler ? '~' : ''}${word.text}`);
    previous = word;
  }
  if (current.length > 0) {
    lines.push(current.join(' '));
  }
  return lines;
}

/** Splits lines into pages of at most `budget` estimated tokens, never splitting a line. */
export function paginate(lines: readonly string[], budget: number = PAGE_TOKEN_BUDGET): string[][] {
  const pages: string[][] = [];
  let page: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = estimateTokens(line) + 1;
    if (page.length > 0 && used + cost > budget) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(line);
    used += cost;
  }
  pages.push(page);
  return pages;
}

/** The requested page (clamped into range) of the compact transcript. */
export function formatTranscript(words: readonly TranscriptWord[], page = 1): TranscriptPage {
  if (words.length === 0) {
    return { text: '(no speech found)', page: 1, pageCount: 1 };
  }
  const pages = paginate(transcriptLines(words));
  const index = Math.min(Math.max(Math.trunc(page), 1), pages.length) - 1;
  return { text: (pages[index] ?? []).join('\n'), page: index + 1, pageCount: pages.length };
}
