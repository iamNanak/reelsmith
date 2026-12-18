import {
  isAccentKind,
  PUNCH_LEAD_MS,
  toOutputMs,
  type CameraMove,
  type TimeRange,
  type TranscriptWord,
} from '@reelsmith/schema';
import { onBeat } from './auto-motion-beats.js';
import type { MotionContext } from './auto-motion-profile.js';
import { beatHints, type BeatHint } from './plan-hints.js';
import { TALKING_HEAD_LIMITS } from './limit-kit.js';
import { comicPunchIns } from './talking-head-limits.js';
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

/** Layouts where a camera move is lost or clashes: the speaker is hidden or boxed in. */
const STILL_LAYOUTS: ReadonlySet<string> = new Set(['split', 'face-circle', 'full-screen']);

/**
 * Source ranges of split, face-circle and full-screen visuals: the camera holds still in a split
 * (CAMERA_IN_SPLIT) and a full-screen picture hides the speaker, so a move there is lost.
 */
export function visualRanges(ctx: Pick<MotionContext, 'plan' | 'timeline'>): TimeRange[] {
  return (ctx.plan.visuals ?? [])
    .filter((visual) => STILL_LAYOUTS.has(visual.layout))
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

/**
 * Punch-ins and zooms in turn, one per beat (or every other beat), around the user's own; each
 * starts on the music's nearest beat when that keeps it clear of the user's moves.
 */
export function baseMoves(ctx: MotionContext): CameraMove[] {
  const busy = busyRanges(ctx);
  const moves = unsnappedBases(ctx, busy);
  const snapped: CameraMove[] = [];
  for (const move of moves) {
    const start = onBeat(move.range.startMs, ctx.grid);
    const range = { startMs: start, endMs: move.range.endMs };
    const prev = snapped.at(-1);
    const ok =
      range.endMs - start >= MIN_BASE_MS &&
      !busy.some((b) => overlaps(b, range)) &&
      (prev === undefined || start - prev.range.startMs >= MIN_BASE_MS);
    const next = ok ? { ...move, range } : move;
    if (prev !== undefined && prev.range.endMs > next.range.startMs) {
      snapped[snapped.length - 1] = {
        ...prev,
        range: { ...prev.range, endMs: next.range.startMs },
      };
    }
    snapped.push(next);
  }
  return snapped;
}

function unsnappedBases(ctx: MotionContext, busy: readonly TimeRange[]): CameraMove[] {
  const { profile } = ctx;
  const words = keptTranscript(ctx);
  const beats = beatHints(words);
  let punchIns = comicPunchIns(ctx.plan).length;
  return beats.flatMap((_, k): CameraMove[] => {
    if (k % profile.baseEvery !== 0) return [];
    const turn = Math.floor(k / profile.baseEvery) % profile.baseKinds.length;
    const wanted = profile.baseKinds[turn] ?? 'zoom';
    // Past the talking-head cap a punch-in becomes a slow zoom.
    const kind =
      wanted === 'punch-in' && punchIns >= TALKING_HEAD_LIMITS.maxPunchIns ? 'zoom' : wanted;
    const span = baseSpan({ beats, k, words }, kind, ctx.analysis.media.durationMs);
    const free = span === undefined ? undefined : longestFree(span, busy);
    if (free === undefined || free.endMs - free.startMs < MIN_BASE_MS) return [];
    if (kind === 'punch-in') punchIns += 1;
    return [{ id: 'auto', kind, range: free, target: 'face', scale: profile.baseScale[kind] }];
  });
}

interface AccentPick {
  readonly word: TranscriptWord;
  /** Source ms the accent starts: its word's onset, or the music's beat within the window. */
  readonly startMs: number;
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
      const strong = number || featured.has(word.i);
      return score < 2 ? [] : [{ word, startMs: word.range.startMs, outputMs, score, strong }];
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
  for (const candidate of accentCandidates(ctx)) {
    if (picks.length >= budget) break;
    const pick = snappedPick(ctx, candidate);
    const start = pick.startMs;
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

/** The pick moved onto the nearest beat, when that moment is still in the reel. */
function snappedPick(ctx: MotionContext, pick: AccentPick): AccentPick {
  const startMs = onBeat(pick.startMs, ctx.grid);
  const outputMs = toOutputMs(ctx.timeline, startMs);
  return outputMs === undefined ? pick : { ...pick, startMs, outputMs };
}

function accentMove(ctx: MotionContext, pick: AccentPick): CameraMove {
  const start = pick.startMs;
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
