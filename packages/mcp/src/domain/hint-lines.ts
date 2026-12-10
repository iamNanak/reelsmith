import type { TranscriptWord } from '@reelsmith/schema';
import {
  beatHints,
  emphasisHints,
  misheardHints,
  type BeatHint,
  type MisheardHint,
} from './plan-hints.js';

/** The deterministic hints `analyze` sends with the transcript, as data. */
export interface TranscriptHints {
  readonly beats: readonly BeatHint[];
  readonly emphasis: readonly number[];
  readonly misheard: readonly MisheardHint[];
}

export function transcriptHints(words: readonly TranscriptWord[]): TranscriptHints {
  const beats = beatHints(words);
  return { beats, emphasis: emphasisHints(words, beats), misheard: misheardHints(words) };
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function beatLabel(index: number, count: number): string {
  if (index === 0) return 'hook';
  return index === count - 1 ? 'last (CTA?)' : `beat ${String(index + 1)}`;
}

function beatLine(beat: BeatHint, label: string): string {
  const words = beat.candidates.map((c) => `${String(c.i)}:${c.text} (${c.kind})`).join(' · ');
  return `    ${label} ${seconds(beat.startMs)}–${seconds(beat.endMs)}: ${words === '' ? '(no strong word)' : words}`;
}

export function misheardLine(hint: MisheardHint): string {
  const first = hint.words[0] ?? 0;
  const last = hint.words[hint.words.length - 1] ?? first;
  const where = first === last ? String(first) : `${String(first)}–${String(last)}`;
  const also = hint.alsoAt.length === 0 ? '' : `; also said at ${hint.alsoAt.join(', ')}`;
  return `${where} "${hint.text}" (confidence ${hint.confidence.toFixed(2)}${also})`;
}

/**
 * The hints as reply lines: candidates for featured words per beat, caption emphasis and
 * likely misheard names. Suggestions only; the agent still reads the story.
 */
export function hintLines(hints: TranscriptHints): string[] {
  if (hints.beats.length === 0) return [];
  const lines = [
    'hints (computed from the transcript; check them against the story, then plan):',
    '  featured-word candidates, one cue per beat (numbers, names and stressed words; never glue words like "the", "its", "on"):',
    ...hints.beats.map((beat, i) => beatLine(beat, beatLabel(i, hints.beats.length))),
    `  caption emphasis candidates: ${hints.emphasis.join(', ') || '(none)'}`,
  ];
  if (hints.misheard.length > 0) {
    lines.push(
      '  possibly misheard names (whisper was unsure): find the real spelling, then add captions.replace [{ from, to }] for each:',
      ...hints.misheard.map((hint) => `    ${misheardLine(hint)}`),
    );
  }
  return lines;
}
