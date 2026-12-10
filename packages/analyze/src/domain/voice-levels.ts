/*
 * Ported from kurbaitaev/ghost-editor, scripts/plan_cut.py and scripts/subcheck.py (the 10 ms
 * energy envelope, onset, offset and pause detection).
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
 * Modified by Reelsmith: rewritten in TypeScript over 16-bit PCM; a fixed dBFS threshold
 * (raised over a loud noise floor) instead of floor + 14 dB.
 */
import type { TimeRange } from '@reelsmith/schema';

/** Voice loudness every `frameMs`, in dBFS (RMS over two frames around each step). */
export interface VoiceLevels {
  readonly frameMs: number;
  readonly db: Float32Array;
}

export const LEVEL_FRAME_MS = 10;
/** Where speech starts and stops on a clean phone recording (−30 dB clips soft first words). */
export const VOICE_THRESHOLD_DB = -37;
/** Over a loud room, speech is this far above the noise floor. */
const FLOOR_MARGIN_DB = 14;
/** A run this many frames above the threshold is voice, not a click. */
const VOICED_RUN = 3;
const SILENCE_DB = -120;

/** dBFS per 10 ms from 16-bit mono samples. */
export function levelsDb(samples: Int16Array, sampleRate: number): VoiceLevels {
  const hop = Math.round((sampleRate * LEVEL_FRAME_MS) / 1000);
  const frames = Math.ceil(samples.length / hop);
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const from = Math.max(0, f * hop - Math.floor(hop / 2));
    const to = Math.min(samples.length, from + 2 * hop);
    let sum = 0;
    for (let k = from; k < to; k++) sum += ((samples[k] ?? 0) / 32768) ** 2;
    const rms = Math.sqrt(sum / Math.max(1, to - from));
    db[f] = rms > 0 ? Math.max(SILENCE_DB, 20 * Math.log10(rms)) : SILENCE_DB;
  }
  return { frameMs: LEVEL_FRAME_MS, db };
}

/** The given threshold, raised to 14 dB over the noise floor (8th percentile) in a loud room. */
export function voiceThreshold(levels: VoiceLevels, thresholdDb = VOICE_THRESHOLD_DB): number {
  if (levels.db.length === 0) return thresholdDb;
  const sorted = Float32Array.from(levels.db).sort();
  const floor = sorted[Math.floor(sorted.length * 0.08)] ?? SILENCE_DB;
  return Math.max(thresholdDb, floor + FLOOR_MARGIN_DB);
}

export interface LevelSearch {
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
  readonly within: TimeRange;
}

function frameOf(levels: VoiceLevels, ms: number): number {
  return Math.max(0, Math.min(levels.db.length, Math.round(ms / levels.frameMs)));
}

function voicedAt(search: LevelSearch, frame: number): boolean {
  for (let k = 0; k < VOICED_RUN; k++) {
    if ((search.levels.db[frame + k] ?? SILENCE_DB) <= search.thresholdDb) return false;
  }
  return true;
}

/** Start of the first voiced run (30 ms above the threshold) in the range; undefined if none. */
export function voiceOnsetMs(search: LevelSearch): number | undefined {
  const { levels, within } = search;
  const last = frameOf(levels, within.endMs) - VOICED_RUN;
  for (let f = frameOf(levels, within.startMs); f <= last; f++) {
    if (voicedAt(search, f)) return f * levels.frameMs;
  }
  return undefined;
}

/** End of the last voiced run in the range; undefined if none. */
export function voiceOffsetMs(search: LevelSearch): number | undefined {
  const { levels, within } = search;
  const first = frameOf(levels, within.startMs);
  for (let f = frameOf(levels, within.endMs) - VOICED_RUN; f >= first; f--) {
    if (voicedAt(search, f)) return (f + VOICED_RUN) * levels.frameMs;
  }
  return undefined;
}

/** Clicks and lip smacks up to this long inside a pause do not end it. */
const CLICK_MS = 50;

/** Stretches at or under the threshold, at least `minMs` long, clicks bridged. */
export function silentRuns(search: LevelSearch, minMs: number): TimeRange[] {
  const { levels, within } = search;
  const runs: TimeRange[] = [];
  let start: number | undefined;
  let loudFrom: number | undefined;
  const end = frameOf(levels, within.endMs);
  for (let f = frameOf(levels, within.startMs); f <= end; f++) {
    const quiet = f < end && (levels.db[f] ?? SILENCE_DB) <= search.thresholdDb;
    if (quiet) {
      start ??= f;
      loudFrom = undefined;
      continue;
    }
    loudFrom ??= f;
    if (start !== undefined && (f === end || (f - loudFrom + 1) * levels.frameMs > CLICK_MS)) {
      runs.push({ startMs: start * levels.frameMs, endMs: loudFrom * levels.frameMs });
      start = undefined;
    }
  }
  return runs.filter((run) => run.endMs - run.startMs >= minMs);
}

/** How much of the range is above the threshold, in ms. */
export function voicedMs(search: LevelSearch): number {
  const { levels, within } = search;
  let frames = 0;
  for (let f = frameOf(levels, within.startMs); f < frameOf(levels, within.endMs); f++) {
    if ((levels.db[f] ?? SILENCE_DB) > search.thresholdDb) frames += 1;
  }
  return frames * levels.frameMs;
}
