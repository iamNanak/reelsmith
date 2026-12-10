/*
 * Ported from kurbaitaev/ghost-editor, scripts/plan_cut.py (edges from the voice, pause trim).
 * Copyright (c) 2026 kurbaitaev. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified by Reelsmith: works on our cuts (removed ranges) instead of kept pieces; edges never
 * come closer to a transcript word than `minWordGapMs` and never land inside one; no face or
 * blink rules (our face track has boxes only).
 */
import type { Cut, TimeRange, TranscriptWord } from '@reelsmith/schema';
import {
  silentRuns,
  voiceOffsetMs,
  voiceOnsetMs,
  type LevelSearch,
  type VoiceLevels,
} from './voice-levels.js';

export interface EdgeOptions {
  /** Room kept before the voice starts again. */
  readonly leadMs: number;
  /** Room kept after the voice stops. */
  readonly tailMs: number;
  /** Never closer than this to a transcript word (the plan check warns under 120 ms). */
  readonly minWordGapMs: number;
}

export const DEFAULT_EDGES: EdgeOptions = { leadMs: 120, tailMs: 180, minWordGapMs: 120 };

/** How far around an edge the voice is looked for. */
const SEARCH_MS = 350;
const MIN_CUT_MS = 200;

export interface SnapInput {
  readonly cuts: readonly Cut[];
  readonly words: readonly TranscriptWord[];
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
  readonly options?: EdgeOptions;
}

/**
 * Moves each cut's edges to where the voice really stops and starts (RMS over the threshold),
 * plus tail and lead, so a word whisper timed short is not clipped and silence whisper gave to a
 * word is not kept. An edge never enters a word; a cut that would shrink under 200 ms is left.
 */
export function snapCutEdges(input: SnapInput): Cut[] {
  const options = input.options ?? DEFAULT_EDGES;
  return input.cuts.map((cut) => {
    const startMs = snappedStart({ input, cut, options });
    const endMs = snappedEnd({ input, cut, options });
    return endMs - startMs >= MIN_CUT_MS ? { ...cut, range: { startMs, endMs } } : cut;
  });
}

interface EdgeInput {
  readonly input: SnapInput;
  readonly cut: Cut;
  readonly options: EdgeOptions;
}

function inside(word: TranscriptWord, range: TimeRange): boolean {
  return word.range.startMs >= range.startMs && word.range.endMs <= range.endMs;
}

function search(
  input: { readonly levels: VoiceLevels; readonly thresholdDb: number },
  within: TimeRange,
): LevelSearch {
  return { levels: input.levels, thresholdDb: input.thresholdDb, within };
}

function clamp(value: number, low: number, high: number): number | undefined {
  return low > high ? undefined : Math.min(high, Math.max(low, value));
}

function snappedStart({ input, cut, options }: EdgeInput): number {
  const { range } = cut;
  const before = input.words.findLast((word) => word.range.endMs <= range.startMs);
  if (before === undefined || range.startMs === 0) return range.startMs;
  const removed = input.words.find((word) => inside(word, range));
  const limit = Math.min(removed?.range.startMs ?? range.endMs, range.endMs - MIN_CUT_MS);
  const within = {
    startMs: before.range.startMs,
    endMs: Math.min(range.startMs + SEARCH_MS, limit),
  };
  const voiceEnd = voiceOffsetMs(search(input, within)) ?? before.range.endMs;
  // Voice still on where the search ends: no pause to snap to.
  if (voiceEnd >= within.endMs) return range.startMs;
  const low = before.range.endMs + options.minWordGapMs;
  return clamp(voiceEnd + options.tailMs, low, limit) ?? range.startMs;
}

function snappedEnd({ input, cut, options }: EdgeInput): number {
  const { range } = cut;
  const after = input.words.find((word) => word.range.startMs >= range.endMs);
  if (after === undefined) return range.endMs;
  const removed = input.words.findLast((word) => inside(word, range));
  const limit = Math.max(removed?.range.endMs ?? range.startMs, range.startMs + MIN_CUT_MS);
  const within = { startMs: Math.max(range.endMs - SEARCH_MS, limit), endMs: after.range.endMs };
  const voiceStart = voiceOnsetMs(search(input, within)) ?? after.range.startMs;
  if (voiceStart <= within.startMs) return range.endMs;
  const high = after.range.startMs - options.minWordGapMs;
  return clamp(voiceStart - options.leadMs, limit, high) ?? range.endMs;
}

export interface TightenOptions {
  /** Pauses longer than this inside kept speech are shortened… */
  readonly maxPauseMs: number;
  /** …to this much silence: 61 % kept after the voice, the rest before it. */
  readonly keepMs: number;
  readonly minWordGapMs: number;
}

export const DEFAULT_TIGHTEN: TightenOptions = { maxPauseMs: 260, keepMs: 180, minWordGapMs: 40 };

/** Shorter pause cuts are not worth a jump. */
const MIN_TIGHTEN_MS = 60;
const TAIL_SHARE = 0.61;

export interface TightenInput {
  readonly kept: readonly TimeRange[];
  readonly words: readonly TranscriptWord[];
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
  readonly options?: TightenOptions;
}

/**
 * Optional pace cuts: every silence over 0.26 s inside the kept ranges shrinks to 0.18 s. A
 * cut stops short of every transcript word, so it never splits one.
 */
export function tightenPauses(input: TightenInput): Cut[] {
  const options = input.options ?? DEFAULT_TIGHTEN;
  const ranges = input.kept.flatMap((range) =>
    silentRuns(search(input, range), options.maxPauseMs + 1).flatMap((pause) => {
      const cut = pauseCut({ pause, words: input.words, options });
      return cut === undefined ? [] : [cut];
    }),
  );
  return ranges.map((range, k) => ({ id: `tighten-${String(k + 1)}`, range, reason: 'dead-air' }));
}

interface PauseInput {
  readonly pause: TimeRange;
  readonly words: readonly TranscriptWord[];
  readonly options: TightenOptions;
}

function pauseCut({ pause, words, options }: PauseInput): TimeRange | undefined {
  const tail = Math.round(options.keepMs * TAIL_SHARE);
  const want = { startMs: pause.startMs + tail, endMs: pause.endMs - (options.keepMs - tail) };
  if (words.some((word) => inside(word, want))) return undefined;
  // Whisper stretches words over pauses; the cut stops short of them instead of splitting one.
  const before = words.findLast((word) => word.range.startMs < want.startMs);
  const after = words.find((word) => word.range.endMs > want.endMs);
  // Only pauses between words: lead-in and trailing silence are dead air, not pace.
  if (before === undefined || after === undefined) return undefined;
  const startMs = Math.max(want.startMs, before.range.endMs + options.minWordGapMs);
  const endMs = Math.min(want.endMs, after.range.startMs - options.minWordGapMs);
  return endMs - startMs >= MIN_TIGHTEN_MS ? { startMs, endMs } : undefined;
}
