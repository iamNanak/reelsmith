import type { TranscriptWord } from '@reelsmith/schema';

const FILLERS = new Set(['um', 'uh', 'um,', 'uh,', 'erm']);

/**
 * Timed words from plain text: each word lasts `wordMs` with `gapMs` between words; a "|"
 * token is a pause of `pauseMs`. Fillers (um, uh) are flagged.
 */
export function timedWords(
  text: string,
  opts: { startMs?: number; wordMs?: number; gapMs?: number; pauseMs?: number; from?: number } = {},
): TranscriptWord[] {
  const { wordMs = 300, gapMs = 100, pauseMs = 1200 } = opts;
  let at = opts.startMs ?? 0;
  const words: TranscriptWord[] = [];
  for (const token of text.split(/\s+/u).filter((t) => t !== '')) {
    if (token === '|') {
      at += pauseMs;
      continue;
    }
    const i = (opts.from ?? 0) + words.length;
    words.push({
      i,
      text: token,
      range: { startMs: at, endMs: at + wordMs },
      confidence: 0.95,
      filler: FILLERS.has(token.toLowerCase()),
    });
    at += wordMs + gapMs;
  }
  return words;
}
