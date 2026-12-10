/*
 * Ported from kurbaitaev/ghost-editor, scripts/subcheck.py (hidden-restart check).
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
 * Modified by Reelsmith: rewritten in TypeScript; a restart inside a kept piece becomes a
 * suggested cut (only when no transcript word straddles its edges), the other findings are notes.
 */
import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { retakeKey } from './retakes.js';
import type { CutProposal } from './suggest-cuts.js';
import { silentRuns, voiceOnsetMs, type VoiceLevels } from './voice-levels.js';

/** Pauses this long split a kept piece into parts that are transcribed on their own. */
export const RESTART_PAUSE_MS = 150;
/** A whisper word longer than this hides a stretched or swallowed word. */
const LONG_WORD_MS = 700;
/** Room kept before the restart's voice. */
const RESTART_LEAD_MS = 120;
const MIN_RESTART_CUT_MS = 200;

export interface RestartPiece {
  readonly range: TimeRange;
  readonly parts: readonly TimeRange[];
}

export interface PieceInput {
  readonly kept: readonly TimeRange[];
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
}

/** Kept ranges split at their pauses; only pieces of two or more voiced parts are returned. */
export function restartPieces({ kept, levels, thresholdDb }: PieceInput): RestartPiece[] {
  return kept
    .map((range) => {
      const pauses = silentRuns({ levels, thresholdDb, within: range }, RESTART_PAUSE_MS);
      const edges = [range.startMs, ...pauses.flatMap((p) => [p.startMs, p.endMs]), range.endMs];
      const parts = [];
      for (let k = 0; k + 1 < edges.length; k += 2) {
        const part = { startMs: edges[k] ?? 0, endMs: edges[k + 1] ?? 0 };
        const voiced = voiceOnsetMs({ levels, thresholdDb, within: part }) !== undefined;
        if (voiced && part.endMs - part.startMs >= 100) parts.push(part);
      }
      return { range, parts };
    })
    .filter((piece) => piece.parts.length > 1);
}

/** One part as whisper heard it on its own. */
export interface HeardPart {
  readonly range: TimeRange;
  readonly words: readonly { readonly text: string; readonly filler: boolean }[];
}

export interface RestartNote {
  readonly kind: 'restart' | 'restart-across-pieces' | 'long-word';
  readonly atMs: number;
  readonly text: string;
  /** The suggested cut, when the restart can be cut cleanly. */
  readonly cut?: TimeRange;
}

export interface RestartInput {
  readonly pieces: readonly (readonly HeardPart[])[];
  readonly words: readonly TranscriptWord[];
  readonly durationMs: number;
}

export interface RestartFindings {
  readonly proposals: readonly CutProposal[];
  readonly notes: readonly RestartNote[];
}

/**
 * A part that opens with the same two words as the part just before it is a restart
 * whole-file whisper merged away ("the one who doesn't fe" | "the one who doesn't feel"); the
 * earlier part, up to the restart, is the false start.
 */
export function findHiddenRestarts(input: RestartInput): RestartFindings {
  const proposals: CutProposal[] = [];
  const notes: RestartNote[] = [];
  let previousOpening: string | undefined;
  for (const parts of input.pieces) {
    const near = piecePlace(parts);
    const openings = parts.map((part) => opening({ part, near, words: input.words }));
    for (const note of restartsIn({ parts, openings, input })) {
      notes.push(note.note);
      if (note.proposal !== undefined) proposals.push(note.proposal);
    }
    const first = parts[0];
    if (first !== undefined && openings[0] !== undefined && openings[0] === previousOpening) {
      const text = `A piece opens like the one before (${heardText(first)}): a restart split across a cut.`;
      notes.push({ kind: 'restart-across-pieces', atMs: first.range.startMs, text });
    }
    previousOpening = openings[0];
  }
  return { proposals, notes };
}

/** Whisper on a short part may make words up; the opening must be in the transcript nearby. */
const NEAR_MS = 500;

function piecePlace(parts: readonly HeardPart[]): TimeRange {
  return {
    startMs: (parts[0]?.range.startMs ?? 0) - NEAR_MS,
    endMs: (parts.at(-1)?.range.endMs ?? 0) + NEAR_MS,
  };
}

interface OpeningInput {
  readonly part: HeardPart;
  readonly near: TimeRange;
  readonly words: readonly TranscriptWord[];
}

function opening({ part, near, words }: OpeningInput): string | undefined {
  const keys = part.words
    .filter((word) => !word.filler)
    .map((word) => retakeKey(word.text))
    .filter((key) => key !== '');
  const [first, second] = keys;
  if (first === undefined || second === undefined) return undefined;
  const heardNear = words.some(
    (word) =>
      retakeKey(word.text) === first &&
      word.range.endMs >= near.startMs &&
      word.range.startMs <= near.endMs,
  );
  return heardNear ? `${first} ${second}` : undefined;
}

function heardText(part: HeardPart): string {
  return `"${part.words.map((word) => word.text).join(' ')}"`;
}

interface PieceRestarts {
  readonly parts: readonly HeardPart[];
  readonly openings: readonly (string | undefined)[];
  readonly input: RestartInput;
}

function restartsIn({ parts, openings, input }: PieceRestarts) {
  return parts.flatMap((part, k) => {
    // Only the part just before: anything between would be another line, not a false start.
    const from = k - 1;
    const start = parts[from];
    if (start === undefined || openings[from] === undefined || openings[from] !== openings[k]) {
      return [];
    }
    const window = { startMs: start.range.startMs, endMs: part.range.startMs };
    const proposal = restartCut(window, input);
    const heard = parts
      .slice(from, k + 1)
      .map(heardText)
      .join(' | ');
    const text =
      proposal === undefined
        ? `Hidden restart ${heard}; a transcript word crosses its edge, so cut it by hand.`
        : `Hidden restart ${heard}: the false start is cut. Whisper may have heard these words once, so check the captions here.`;
    const note: RestartNote = {
      kind: 'restart',
      atMs: window.startMs,
      text,
      ...(proposal === undefined ? {} : { cut: proposal.range }),
    };
    return [{ note, proposal }];
  });
}

/** Room kept after the word before the false start, as for every other cut. */
const EDGE_MS = { min: 120, pad: 150 } as const;

/**
 * From the false start to just before the restart's voice. The end comes from the voice, not
 * from the transcript: whisper put the restart's first words inside the false start.
 */
function restartCut(window: TimeRange, input: RestartInput): CutProposal | undefined {
  const before = input.words.findLast((w) => w.range.endMs <= window.startMs);
  const startMs =
    before === undefined
      ? window.startMs
      : Math.max(
          before.range.endMs + EDGE_MS.min,
          Math.min(before.range.endMs + EDGE_MS.pad, window.startMs),
        );
  const range = { startMs, endMs: window.endMs - RESTART_LEAD_MS };
  const straddles = input.words.some(
    (w) =>
      (w.range.startMs < range.startMs && w.range.endMs > range.startMs) ||
      (w.range.startMs < range.endMs && w.range.endMs > range.endMs),
  );
  return straddles || range.endMs - range.startMs < MIN_RESTART_CUT_MS
    ? undefined
    : { range, reason: 'retake' };
}

/**
 * Kept words with over 0.7 s of voice in them: whisper stretched a word over a stumble or a
 * swallowed word. `voiced` measures the voice in a range; without it the word's length counts,
 * which also flags words whisper stretched over a silent pause.
 */
export function longWordNotes(
  words: readonly TranscriptWord[],
  voiced: (range: TimeRange) => number = (r) => r.endMs - r.startMs,
): RestartNote[] {
  return words
    .filter((word) => word.range.endMs - word.range.startMs > LONG_WORD_MS)
    .filter((word) => voiced(word.range) > LONG_WORD_MS)
    .map((word) => ({
      kind: 'long-word',
      atMs: word.range.startMs,
      text: `"${word.text}" holds ${(voiced(word.range) / 1000).toFixed(1)} s of voice: listen for a stumble or a swallowed word.`,
    }));
}
