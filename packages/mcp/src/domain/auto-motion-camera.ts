import {
  isAccentKind,
  PUNCH_LEAD_MS,
  toOutputMs,
  type CameraMove,
  type TimeRange,
  type TranscriptWord,
} from '@reelsmith/schema';
import type { MotionContext } from './auto-motion-profile.js';
import { beatHints, type BeatHint } from './plan-hints.js';
import { isContentWord, isNumberWord } from './word-kinds.js';

/** A base move shorter than this reads as a glitch, not a camera move. */
export const MIN_BASE_MS = 1200;
/** Room after the last word before the last move ends. */
const TAIL_MS = 300;
/** About one stressed syllable: the length the plan checker suggests for an accent. */
const ACCENT_MS = 400;
/** The plan's own limit on accents (CAMERA_ACCENTS_MANY above it). */
const MAX_ACCENTS = 3;
/** A punch-in's jump already stresses its word; an accent there would only double it. */
const BASE_START_CLEAR_MS = 500;
/** A visual's own entrance (200 ms lead-in, then its pop) is the beat there; no accent on top. */
const ENTRANCE_CLEAR_MS = 600;

/** Transcript words that survive the cuts. */
export function keptTranscript(ctx: MotionContext): TranscriptWord[] {
  const kept = new Set(ctx.timeline.words.map((word) => word.i));
  return ctx.analysis.transcript.words.filter((word) => kept.has(word.i));
}

/** Source ranges a new move must stay out of: user base moves and covering visuals. */
function busyRanges(ctx: MotionContext): TimeRange[] {
  const bases = (ctx.plan.camera?.moves ?? [])
    .filter((move) => !isAccentKind(move.kind))
    .map((move) => move.range);
  return [...bases, ...visualRanges(ctx)];
}

/**
 * Source ranges of split and full-screen visuals: the camera holds still in a split
 * (CAMERA_IN_SPLIT) and a full-screen picture hides the speaker, so a move there is lost.
 */
export function visualRanges(ctx: Pick<MotionContext, 'plan' | 'timeline'>): TimeRange[] {
  return (ctx.plan.visuals ?? [])
    .filter((visual) => visual.layout === 'split' || visual.layout === 'full-screen')
    .flatMap((visual) => {
      const words = ctx.timeline.words.filter(
        (w) => w.i >= visual.anchor.startWord && w.i <= visual.anchor.endWord,
      );
      const first = words.at(0);
      const last = words.at(-1);
      return first === undefined || last === undefined
        ? []
        : [{ startMs: first.source.startMs, endMs: last.source.endMs }];
    });
}

/** A visual's range widened back over its entrance: an accent there fights the entrance. */
export function withEntrance(range: TimeRange): TimeRange {
  return { startMs: range.startMs - ENTRANCE_CLEAR_MS, endMs: range.endMs };
}

export const overlaps = (a: TimeRange, b: TimeRange): boolean =>
  a.startMs < b.endMs && b.startMs < a.endMs;

/** The longest piece of `span` that no busy range touches. */
export function longestFree(span: TimeRange, busy: readonly TimeRange[]): TimeRange | undefined {
  let pieces: TimeRange[] = [span];
  for (const range of busy) {
    pieces = pieces.flatMap((piece) =>
      overlaps(piece, range)
        ? [
            { startMs: piece.startMs, endMs: range.startMs },
            { startMs: range.endMs, endMs: piece.endMs },
          ].filter((part) => part.endMs > part.startMs)
        : [piece],
    );
  }
  return pieces.sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs))[0];
}

interface BeatSpan {
  readonly beats: readonly BeatHint[];
  readonly k: number;
  readonly words: readonly TranscriptWord[];
}

/** A punch-in lands on the beat's key word; the hook beat and zooms start with the beat. */
function baseSpan(at: BeatSpan, kind: string, durationMs: number): TimeRange | undefined {
  const beat = at.beats[at.k];
  if (beat === undefined) return undefined;
  const next = at.beats[at.k + 1];
  const endMs = next?.startMs ?? Math.min(durationMs, beat.endMs + TAIL_MS);
  const key = at.words.find((word) => word.i === beat.candidates[0]?.i);
  const onKey =
    kind === 'punch-in' && at.k > 0 && key !== undefined && endMs - key.range.startMs >= 2000;
  return { startMs: onKey ? key.range.startMs : beat.startMs, endMs };
}

/** Punch-ins and zooms in turn, one per beat (or every other beat), around the user's own. */
export function baseMoves(ctx: MotionContext): CameraMove[] {
  const { profile } = ctx;
  const words = keptTranscript(ctx);
  const beats = beatHints(words);
  const busy = busyRanges(ctx);
  return beats.flatMap((_, k): CameraMove[] => {
    if (k % profile.baseEvery !== 0) return [];
    const turn = Math.floor(k / profile.baseEvery) % profile.baseKinds.length;
    const kind = profile.baseKinds[turn] ?? 'zoom';
    const span = baseSpan({ beats, k, words }, kind, ctx.analysis.media.durationMs);
    const free = span === undefined ? undefined : longestFree(span, busy);
    if (free === undefined || free.endMs - free.startMs < MIN_BASE_MS) return [];
    return [{ id: 'auto', kind, range: free, target: 'face', scale: profile.baseScale[kind] }];
  });
}

interface AccentPick {
  readonly word: TranscriptWord;
  readonly outputMs: number;
  readonly score: number;
  readonly strong: boolean;
}

/** First content word of each featured cue: where the big word lands. */
function featuredWords(ctx: MotionContext, words: readonly TranscriptWord[]): Set<number> {
  const cues = ctx.plan.style.slots['featured'];
  if (!Array.isArray(cues)) return new Set();
  return new Set(
    cues.flatMap((cue: { anchor?: { startWord?: unknown; endWord?: unknown } }) => {
      const from = Number(cue.anchor?.startWord);
      const to = Number(cue.anchor?.endWord ?? from);
      const word = words.find((w) => w.i >= from && w.i <= to && isContentWord(w));
      return word === undefined ? [] : [word.i];
    }),
  );
}

/** Kept content words worth an accent, best first: featured, emphasised, numbers. */
function accentCandidates(ctx: MotionContext): AccentPick[] {
  const words = keptTranscript(ctx);
  const featured = featuredWords(ctx, words);
  const emphasis = new Set(ctx.plan.captions.emphasis);
  return words
    .flatMap((word): AccentPick[] => {
      const outputMs = toOutputMs(ctx.timeline, word.range.startMs);
      if (outputMs === undefined || !isContentWord(word)) return [];
      const number = isNumberWord(word.text);
      const score =
        (featured.has(word.i) ? 3 : 0) + (emphasis.has(word.i) ? 2 : 0) + (number ? 2 : 0);
      return score < 2 ? [] : [{ word, outputMs, score, strong: number || featured.has(word.i) }];
    })
    .sort((a, b) => b.score - a.score || a.outputMs - b.outputMs);
}

/** Source ms where a base move jumps in: the punch-ins, the user's and these. */
function jumpStarts(ctx: MotionContext, bases: readonly CameraMove[]): number[] {
  return [...(ctx.plan.camera?.moves ?? []), ...bases]
    .filter((move) => move.kind === 'punch-in')
    .map((move) => move.range.startMs);
}

/**
 * Punch and hit accents on the strongest words, spread out, within the plan's limit of three,
 * and away from where a punch-in (`bases` included) already jumps.
 */
export function accentMoves(ctx: MotionContext, bases: readonly CameraMove[]): CameraMove[] {
  const own = (ctx.plan.camera?.moves ?? []).filter((move) => isAccentKind(move.kind));
  const budget = Math.min(ctx.profile.accents, MAX_ACCENTS - own.length);
  const taken = own.flatMap((move) => toOutputMs(ctx.timeline, move.range.startMs) ?? []);
  const visuals = visualRanges(ctx).map(withEntrance);
  const jumps = jumpStarts(ctx, bases);
  const picks: AccentPick[] = [];
  for (const pick of accentCandidates(ctx)) {
    if (picks.length >= budget) break;
    const start = pick.word.range.startMs;
    const range = { startMs: start, endMs: start + ACCENT_MS };
    const spaced = taken.every((ms) => Math.abs(ms - pick.outputMs) >= ctx.profile.accentGapMs);
    const fits = start >= PUNCH_LEAD_MS && range.endMs <= ctx.analysis.media.durationMs;
    const clear = jumps.every((ms) => Math.abs(ms - start) >= BASE_START_CLEAR_MS);
    if (!spaced || !fits || !clear || visuals.some((visual) => overlaps(visual, range))) continue;
    picks.push(pick);
    taken.push(pick.outputMs);
  }
  return picks.map((pick) => accentMove(ctx, pick));
}

function accentMove(ctx: MotionContext, pick: AccentPick): CameraMove {
  const start = pick.word.range.startMs;
  const kind = pick.strong ? 'hit' : 'punch';
  const scale = pick.strong ? ctx.profile.hitScale : ctx.profile.punchScale;
  return {
    id: 'auto',
    kind,
    range: { startMs: start, endMs: start + ACCENT_MS },
    target: 'face',
    scale,
  };
}
