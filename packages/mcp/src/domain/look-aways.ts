/*
 * Ported from kurbaitaev/ghost-editor, scripts/plan_cut.py (off-lens windows: keep or cover).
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
 * Modified by Reelsmith: our face track has boxes only, so "eyes off" is "no face" and the head
 * turn is estimated from the box getting narrower than usual; a warning, never a change.
 */
import type { FaceTrack, PlanIssue, TimeRange } from '@reelsmith/schema';
import { coveredBy, seconds, warn, type LimitContext } from './limit-kit.js';
import { overlapMs, toOutputRanges } from './reel-windows.js';

interface LookAway {
  readonly range: TimeRange;
  readonly why: string;
}

/** Flagged samples this close count as one look-away. */
const JOIN_MS = 150;
const MAX_LISTED = 5;
/** A look-away shorter than this on the output is a flash, not worth a fix. */
const MIN_OUTPUT_MS = 100;

/** Real look-aways (over 0.5 s or a turn over 12°) that stay on screen with nothing over them. */
export function lookAwayIssues(context: LimitContext): PlanIssue[] {
  const track = context.faceTrack;
  if (track === undefined || track.samples.length < 2) return [];
  const open = findLookAways(track, context.limits).flatMap((look) =>
    toOutputRanges(context.timeline, look.range)
      .filter((out) => out.endMs - out.startMs >= MIN_OUTPUT_MS)
      .filter((out) => !coveredBy(out, context.windows) && !punchedIn(look.range, context))
      .map((out) => ({ ...look, out })),
  );
  if (open.length === 0) return [];
  const list = open
    .slice(0, MAX_LISTED)
    .map(
      (l) =>
        `${seconds(l.out.startMs)}–${seconds(l.out.endMs)} (${l.why}; source ${String(l.range.startMs)}–${String(l.range.endMs)} ms)`,
    )
    .join(', ');
  return [
    warn(
      { code: 'LOOKAWAY_UNCOVERED', path: 'visuals' },
      `${String(open.length)} real look-away${open.length === 1 ? '' : 's'} stay on screen: ${list}${open.length > MAX_LISTED ? ', …' : ''}. Blinks, glances and small nods are fine and were left out.`,
      'Cheapest fix first: cut it (cuts, source ms), a tight punch-in over it (camera.moves), hold the visual before it a little longer, a split insert; full-screen B-roll last.',
    ),
  ];
}

function punchedIn(source: TimeRange, context: LimitContext): boolean {
  return (context.plan.camera?.moves ?? []).some(
    (move) =>
      move.kind === 'punch-in' &&
      overlapMs(move.range, source) >= 0.8 * (source.endMs - source.startMs),
  );
}

interface Flagged {
  readonly atMs: number;
  readonly yaw: number | undefined;
}

/** Head turn from the box width against its usual width-to-height ratio. */
function yawOf(track: FaceTrack): (box: { w: number; h: number }) => number {
  const ratios = track.samples
    .flatMap((s) => (s.box === undefined || s.box.h <= 0 ? [] : [s.box.w / s.box.h]))
    .sort((a, b) => a - b);
  const usual = ratios[Math.floor(ratios.length / 2)] ?? 1;
  return (box) => (Math.acos(Math.min(1, box.w / box.h / usual)) * 180) / Math.PI;
}

export function findLookAways(
  track: FaceTrack,
  limits: { lookAwayMs: number; lookAwayDeg: number },
): LookAway[] {
  const yaw = yawOf(track);
  const step = sampleStep(track);
  const flagged: Flagged[] = track.samples.flatMap((s) => {
    const turn = s.box === undefined ? undefined : yaw(s.box);
    return turn === undefined || turn > limits.lookAwayDeg ? [{ atMs: s.atMs, yaw: turn }] : [];
  });
  return runs(flagged, step).flatMap((run) => {
    const range = { startMs: run[0]?.atMs ?? 0, endMs: (run.at(-1)?.atMs ?? 0) + step };
    const turns = run.flatMap((f) => (f.yaw === undefined ? [] : [f.yaw]));
    const long = range.endMs - range.startMs > limits.lookAwayMs;
    const turned = turns.length >= 2 && Math.max(...turns) > limits.lookAwayDeg;
    if (!long && !turned) return [];
    const why = turned
      ? `head turned about ${Math.max(...turns).toFixed(0)}°`
      : `no face for ${seconds(range.endMs - range.startMs)}`;
    return [{ range, why }];
  });
}

function sampleStep(track: FaceTrack): number {
  const gaps = track.samples.slice(1).map((s, k) => s.atMs - (track.samples[k]?.atMs ?? s.atMs));
  return [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 100;
}

function runs(flagged: readonly Flagged[], step: number): Flagged[][] {
  const out: Flagged[][] = [];
  for (const f of flagged) {
    const last = out.at(-1);
    const previous = last?.at(-1);
    if (last !== undefined && previous !== undefined && f.atMs - previous.atMs <= step + JOIN_MS) {
      last.push(f);
    } else {
      out.push([f]);
    }
  }
  return out;
}
