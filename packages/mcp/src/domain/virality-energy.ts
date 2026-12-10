import type { TranscriptWord } from '@reelsmith/schema';
import { loudnessOf, type LoudnessTrack } from './loudness.js';
import type { PartResult } from './virality-parts.js';

const HOOK_MS = 3_000;
const PACE_WINDOW_MS = 3_000;
/** Fewer words with a loudness than this and there is nothing to judge delivery on. */
const MIN_WORDS = 4;
/** A sound between words this loud (vs the voice) and this long reads as a laugh or applause. */
const BURST_BELOW_VOICE_DB = 6;
const BURST_MIN_MS = 400;
const BURST_MAX_MS = 2_500;
/** Room around a word's timing (whisper's edges are loose), so a word's own tail is no burst. */
const WORD_EDGE_MS = 100;
/** Sound within this of the voice, with no word over it, is speech or music nobody transcribed. */
const UNWORDED_BELOW_VOICE_DB = 10;
/** Whisper misses offsets by a word or two; one outlier word is capped, not squared. */
const MAX_OFFSET_DB = 10;

export interface EnergyFacts {
  /** RMS of each word's loudness against its neighbours, in dB: emphasis vs a flat voice. */
  readonly emphasisDb: number;
  /** Median word loudness of the first 3 s minus the rest's, in dB. */
  readonly hookLiftDb: number;
  readonly hookEmphasisDb: number;
  /** Coefficient of variation of words/s over 3 s windows; undefined under two windows. */
  readonly paceVariation: number | undefined;
  /** Laugh- or applause-like bursts: loud sound between words, 0.4–2.5 s. */
  readonly bursts: number;
  /** Share of the clip that sounds like the voice but has no words (a loop, music, another language). */
  readonly unworded: number;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** Word loudness against its neighbours (±4 words), so a slow level drift is not emphasis. */
const NEIGHBOURS = 4;

function localEmphasis(values: readonly number[]): number {
  const offsets = values.map((v, i) => {
    const offset = v - median(values.slice(Math.max(0, i - NEIGHBOURS), i + NEIGHBOURS + 1));
    return Math.max(-MAX_OFFSET_DB, Math.min(MAX_OFFSET_DB, offset));
  });
  return Math.sqrt(offsets.reduce((sum, d) => sum + d * d, 0) / Math.max(1, offsets.length));
}

const deviation = (values: readonly number[]): number => {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
};

function paceVariation(words: readonly TranscriptWord[], span: Span): number | undefined {
  const rates: number[] = [];
  for (let at = span.startMs; at + PACE_WINDOW_MS <= span.endMs; at += PACE_WINDOW_MS) {
    const inside = words.filter(
      (w) => w.range.startMs >= at && w.range.startMs < at + PACE_WINDOW_MS,
    );
    rates.push(inside.length);
  }
  const mean = rates.reduce((sum, r) => sum + r, 0) / Math.max(1, rates.length);
  return rates.length < 2 || mean === 0 ? undefined : deviation(rates) / mean;
}

interface Span {
  readonly startMs: number;
  readonly endMs: number;
}

/** Steps of the span not under any word whose loudness is near the voice's. */
function loudGaps(track: LoudnessTrack, words: readonly TranscriptWord[], floorDb: number) {
  const covered = new Set<number>();
  for (const word of words) {
    const first = Math.floor((word.range.startMs - WORD_EDGE_MS) / track.stepMs);
    const last = Math.ceil((word.range.endMs + WORD_EDGE_MS) / track.stepMs);
    for (let i = first; i < last; i++) covered.add(i);
  }
  return (i: number): boolean => !covered.has(i) && (track.db[i] ?? -Infinity) >= floorDb;
}

function stepsOf(track: LoudnessTrack, span: Span): { first: number; last: number } {
  return {
    first: Math.ceil(span.startMs / track.stepMs),
    last: Math.floor(span.endMs / track.stepMs),
  };
}

function burstCount(track: LoudnessTrack, at: GapScan): number {
  const loud = loudGaps(track, at.words, at.voiceDb - BURST_BELOW_VOICE_DB);
  const { first, last } = stepsOf(track, at.span);
  let bursts = 0;
  let run = 0;
  for (let i = first; i <= last; i++) {
    if (loud(i) && i < last) {
      run += 1;
      continue;
    }
    const ms = run * track.stepMs;
    if (ms >= BURST_MIN_MS && ms <= BURST_MAX_MS) bursts += 1;
    run = 0;
  }
  return bursts;
}

interface GapScan {
  readonly words: readonly TranscriptWord[];
  readonly span: Span;
  readonly voiceDb: number;
}

function unwordedShare(track: LoudnessTrack, at: GapScan): number {
  const loud = loudGaps(track, at.words, at.voiceDb - UNWORDED_BELOW_VOICE_DB);
  const { first, last } = stepsOf(track, at.span);
  let count = 0;
  for (let i = first; i < last; i++) if (loud(i)) count += 1;
  return count / Math.max(1, last - first);
}

/** What the clip's audio says about delivery; undefined when too few words have a loudness. */
export function energyFacts(
  track: LoudnessTrack,
  clip: { words: readonly TranscriptWord[]; startMs: number; endMs: number },
): EnergyFacts | undefined {
  const spoken = clip.words.filter((w) => !w.filler);
  const heard = spoken.flatMap((w) => {
    const db = loudnessOf(track, w.range);
    return db === undefined ? [] : [{ word: w, db }];
  });
  if (heard.length < MIN_WORDS) return undefined;
  const inHook = (h: (typeof heard)[number]) => h.word.range.startMs < clip.startMs + HOOK_MS;
  const hook = heard.filter(inHook).map((h) => h.db);
  const rest = heard.filter((h) => !inHook(h)).map((h) => h.db);
  const all = heard.map((h) => h.db);
  const gaps: GapScan = { words: spoken, span: clip, voiceDb: median(all) };
  return {
    emphasisDb: localEmphasis(all),
    hookLiftDb: hook.length === 0 || rest.length === 0 ? 0 : median(hook) - median(rest),
    hookEmphasisDb: localEmphasis(hook),
    paceVariation: paceVariation(spoken, clip),
    bursts: burstCount(track, gaps),
    unworded: unwordedShare(track, gaps),
  };
}

/** Configurable thresholds; dB from word to word, measured on talks and interviews. */
export const ENERGY_POINTS = {
  /** Points at the flat end (2.5 dB of word-to-word spread) and per dB above it. */
  base: 40,
  perEmphasisDb: 12,
  flatDb: 2.5,
  min: 25,
  max: 85,
  perBurst: 3,
  maxBursts: 2,
  /** Above this share of wordless voice-loud sound the clip loses points (and bursts don't count). */
  unwordedOk: 0.15,
  perUnworded: 100,
  maxUnwordedLoss: 50,
} as const;

function unwordedLoss(share: number): number {
  const p = ENERGY_POINTS;
  return share <= p.unwordedOk ? 0 : Math.min(p.maxUnwordedLoss, (share - 0.1) * p.perUnworded);
}

function hookLiftPoints(liftDb: number): number {
  if (liftDb >= 2) return 10;
  if (liftDb >= 0) return 5;
  if (liftDb >= -2) return 0;
  return liftDb >= -4 ? -8 : -15;
}

function energyPoints(e: EnergyFacts): number {
  const p = ENERGY_POINTS;
  const emphasis = p.base + (e.emphasisDb - p.flatDb) * p.perEmphasisDb;
  const hookFlat = e.hookEmphasisDb < 2 ? -5 : 0;
  const hookLively = e.hookEmphasisDb > 4 ? 5 : 0;
  const pace = e.paceVariation === undefined ? 0 : pacePoints(e.paceVariation);
  return (
    Math.max(p.min, Math.min(p.max, emphasis)) +
    hookLiftPoints(e.hookLiftDb) +
    hookFlat +
    hookLively +
    pace +
    (e.unworded > p.unwordedOk ? 0 : p.perBurst * Math.min(p.maxBursts, e.bursts)) -
    unwordedLoss(e.unworded)
  );
}

function pacePoints(variation: number): number {
  if (variation < 0.2) return -5;
  return variation > 0.3 ? 5 : 0;
}

const signed = (db: number): string => `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;

function voiceWord(emphasisDb: number): string {
  if (emphasisDb < 3) return 'flat';
  return emphasisDb < 5 ? 'some emphasis' : 'lively';
}

function energyReason(e: EnergyFacts): string {
  const pace =
    e.paceVariation === undefined ? '' : `; pace varies ${(e.paceVariation * 100).toFixed(0)} %`;
  const plural = e.bursts === 1 ? '' : 's';
  const unworded = e.unworded > ENERGY_POINTS.unwordedOk;
  const bursts =
    e.bursts === 0 || unworded ? '' : `; ${String(e.bursts)} laugh/applause-like burst${plural}`;
  const gap = unworded
    ? `; ${(e.unworded * 100).toFixed(0)} % of the clip is sound with no words (untranscribed speech, music or a loop)`
    : '';
  return (
    `voice ${voiceWord(e.emphasisDb)} (${e.emphasisDb.toFixed(1)} dB word to word); ` +
    `first 3 s ${signed(e.hookLiftDb)} vs the rest, ${voiceWord(e.hookEmphasisDb)}${pace}${bursts}${gap}`
  );
}

/**
 * Energy: delivery from the audio's loudness. Emphasis (how much loudness moves from word to
 * word), the opening 3 s against the rest, pace changes and laugh/applause-like bursts.
 * Without a loudness track it is UNKNOWN: not scored, never assumed lively.
 */
export function energyPart(facts: {
  words: readonly TranscriptWord[];
  startMs: number;
  endMs: number;
  loudness?: LoudnessTrack | undefined;
}): PartResult {
  if (facts.loudness === undefined) {
    return { points: undefined, reason: 'not scored: no audio loudness for this source' };
  }
  const e = energyFacts(facts.loudness, facts);
  if (e === undefined) return { points: undefined, reason: 'not scored: too few words heard' };
  const points = Math.max(0, Math.min(100, Math.round(energyPoints(e))));
  return { points, reason: energyReason(e) };
}
