import {
  engineError,
  err,
  ok,
  type EngineError,
  type Result,
  type TranscriptWord,
} from '@reelsmith/schema';
import { MAX_CLIP_MS } from './media-info.js';
import { spokenWordCount } from './spoken-length.js';

/**
 * Story mode timing (no footage, no text-to-speech): the script is "read" at a fixed pace.
 * Every spoken word takes 60 000 / wpm ms; a comma-like mark adds a short pause and a
 * sentence end a longer one. The same script and pace always give the same timings.
 */
export const DEFAULT_WPM = 160;
export const MIN_WPM = 120;
export const MAX_WPM = 220;
export const COMMA_PAUSE_MS = 250;
export const SENTENCE_PAUSE_MS = 450;
/** Quiet picture before the first word and after the last one. */
export const STORY_LEAD_IN_MS = 500;
export const STORY_TAIL_MS = 1000;

export interface PacedScript {
  /** Transcript words: the script's own text, with computed times. */
  readonly words: TranscriptWord[];
  /** BCP-47: "hi" when the script uses Devanagari, else "en". */
  readonly language: string;
  /** Names the timing source in `transcript.model`, e.g. "reading-pace-160wpm". */
  readonly model: string;
  readonly wpm: number;
  /** Words as read aloud (numbers spelled out), the basis of the pace. */
  readonly spokenWords: number;
  /** Lead-in + reading + pauses + tail: the length of the backdrop clip. */
  readonly durationMs: number;
}

type Pause = 0 | typeof COMMA_PAUSE_MS | typeof SENTENCE_PAUSE_MS;

interface Token {
  readonly text: string;
  readonly spoken: number;
  /** A line break follows: read as a sentence end. */
  readonly lineBreak: boolean;
}

const SENTENCE_END = /(?:[.!?…।॥]|\.\.\.)$/u;
const COMMA_LIKE = /[,;:—–]$/u;
const CLOSERS = /[\s"'”’»)\]}*_\p{Extended_Pictographic}\u{FE0F}\u{200D}]+$/u;
/** A full stop after these is not a sentence end. */
const ABBREVIATIONS = new Set(['mr.', 'mrs.', 'ms.', 'dr.', 'st.', 'vs.', 'e.g.', 'i.e.', 'no.']);

/** The pause that follows a word, from its last punctuation (quotes and emoji skipped). */
export function pauseAfter(text: string): Pause {
  const core = text.replace(CLOSERS, '');
  if (ABBREVIATIONS.has(core.toLowerCase())) {
    return 0;
  }
  if (SENTENCE_END.test(core)) {
    return SENTENCE_PAUSE_MS;
  }
  return COMMA_LIKE.test(core) ? COMMA_PAUSE_MS : 0;
}

/** Whitespace-separated tokens; a token followed by a line break ends a sentence. */
function tokenize(script: string): Token[] {
  const parts = script.normalize('NFC').split(/(\s+)/u);
  const tokens: Token[] = [];
  for (let k = 0; k < parts.length; k += 2) {
    const text = parts[k] ?? '';
    if (text !== '') {
      const gap = parts[k + 1] ?? '';
      tokens.push({ text, spoken: spokenWordCount(text), lineBreak: gap.includes('\n') });
    }
  }
  return tokens;
}

/**
 * Tokens with nothing to say (a lone "—", "।" or emoji) join the word before them, so the
 * caption shows them and their pause still counts; at the very start they join the next word.
 */
function mergeSilent(tokens: readonly Token[]): Token[] {
  const merged: Token[] = [];
  let pending = '';
  for (const token of tokens) {
    const last = merged.at(-1);
    if (token.spoken > 0) {
      const text = pending === '' ? token.text : `${pending} ${token.text}`;
      merged.push({ ...token, text });
      pending = '';
    } else if (last === undefined) {
      pending = pending === '' ? token.text : `${pending} ${token.text}`;
    } else {
      const lineBreak = last.lineBreak || token.lineBreak;
      merged[merged.length - 1] = { ...last, text: `${last.text} ${token.text}`, lineBreak };
    }
  }
  return merged;
}

function wordPause(token: Token): Pause {
  const marked = pauseAfter(token.text);
  return token.lineBreak ? SENTENCE_PAUSE_MS : marked;
}

/** Times on a float cursor, rounded per word, so rounding never adds up over a long script. */
function timeWords(tokens: readonly Token[], wpm: number): TranscriptWord[] {
  const beatMs = 60_000 / wpm;
  let cursor = STORY_LEAD_IN_MS;
  return tokens.map((token, i) => {
    const startMs = Math.round(cursor);
    cursor += token.spoken * beatMs;
    const endMs = Math.round(cursor);
    cursor += i < tokens.length - 1 ? wordPause(token) : 0;
    return { i, text: token.text, range: { startMs, endMs }, confidence: 1, filler: false };
  });
}

function checkPace(wpm: number): Result<number, EngineError> {
  if (Number.isInteger(wpm) && wpm >= MIN_WPM && wpm <= MAX_WPM) {
    return ok(wpm);
  }
  return err(
    engineError(
      'PACE_OUT_OF_RANGE',
      `A reading pace of ${String(wpm)} words per minute is outside ${String(MIN_WPM)}–${String(MAX_WPM)}.`,
      `Use a whole number from ${String(MIN_WPM)} to ${String(MAX_WPM)}; ${String(DEFAULT_WPM)} is the default.`,
    ),
  );
}

function tooLong(durationMs: number, wpm: number): EngineError {
  const fits = Math.floor(((MAX_CLIP_MS - STORY_LEAD_IN_MS - STORY_TAIL_MS) / 60_000) * wpm * 0.9);
  return engineError(
    'STORY_TOO_LONG',
    `At ${String(wpm)} words per minute the script reads for ${String(Math.round(durationMs / 1000))} s; a story can be at most ${String(MAX_CLIP_MS / 1000)} s.`,
    `Keep it to about ${String(fits)} words at this pace, split it into parts, or raise the pace (up to ${String(MAX_WPM)}).`,
  );
}

/** Script text → transcript words timed at a fixed reading pace (default 160 wpm). */
export function paceScript(
  script: string,
  options: { readonly wpm?: number } = {},
): Result<PacedScript, EngineError> {
  const wpm = checkPace(options.wpm ?? DEFAULT_WPM);
  if (!wpm.ok) {
    return wpm;
  }
  const tokens = mergeSilent(tokenize(script));
  if (tokens.length === 0) {
    return err(
      engineError(
        'SCRIPT_EMPTY',
        'The script has no words to show.',
        'Pass the text of the story as script.',
      ),
    );
  }
  const words = timeWords(tokens, wpm.value);
  const durationMs = (words.at(-1)?.range.endMs ?? 0) + STORY_TAIL_MS;
  if (durationMs > MAX_CLIP_MS) {
    return err(tooLong(durationMs, wpm.value));
  }
  return ok({
    words,
    language: scriptLanguage(script),
    model: `reading-pace-${String(wpm.value)}wpm`,
    wpm: wpm.value,
    spokenWords: tokens.reduce((sum, token) => sum + token.spoken, 0),
    durationMs,
  });
}

/** "hi" for a script with Devanagari letters, else "en" (romanised Hindi stays "en"). */
export function scriptLanguage(script: string): string {
  return /\p{Script=Devanagari}/u.test(script) ? 'hi' : 'en';
}
