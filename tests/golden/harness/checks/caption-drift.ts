// Caption drift: the new render's caption events against the approved render's, within a frame.
import type { RenderReport } from '@reelsmith/schema';
import { round, skipped, verdict, type CheckResult } from './check-result.js';

type CaptionEvent = RenderReport['captionEvents'][number];

export interface DriftInput {
  readonly actual: readonly CaptionEvent[];
  /** The approved report's events; undefined when nothing is approved yet. */
  readonly expected: readonly CaptionEvent[] | undefined;
  readonly fps: number;
}

function driftOf(a: CaptionEvent, b: CaptionEvent): number {
  return Math.max(Math.abs(a.startMs - b.startMs), Math.abs(a.endMs - b.endMs));
}

function firstTextChange(
  actual: readonly CaptionEvent[],
  expected: readonly CaptionEvent[],
): string | undefined {
  const index = actual.findIndex((event, i) => event.text !== expected[i]?.text);
  if (index < 0) return undefined;
  const shown = actual[index]?.text ?? '';
  const reference = expected[index]?.text ?? '';
  return `event ${String(index + 1)} shows "${shown}", the reference shows "${reference}"`;
}

/** Events are paired in order; the same count and the same words are required first. */
export function checkCaptionDrift({ actual, expected, fps }: DriftInput): CheckResult {
  if (expected === undefined) return skipped('caption-drift', 'no reference');
  if (actual.length !== expected.length) {
    const detail = `${String(actual.length)} caption events, the reference has ${String(expected.length)}`;
    return verdict('caption-drift', { pass: false, detail });
  }
  const changed = firstTextChange(actual, expected);
  if (changed !== undefined) return verdict('caption-drift', { pass: false, detail: changed });
  const frameMs = 1000 / fps;
  const drifts = actual.map((event, i) => driftOf(event, expected[i] ?? event));
  const maxDriftMs = drifts.reduce((max, drift) => Math.max(max, drift), 0);
  const late = drifts.findIndex((drift) => drift > frameMs);
  const metrics = { events: actual.length, maxDriftMs: round(maxDriftMs, 1) };
  const detail =
    late < 0
      ? `every caption is within one frame (${String(round(frameMs, 1))} ms) of the reference`
      : `"${actual[late]?.text ?? ''}" (event ${String(late + 1)}) moved ${String(drifts[late])} ms, more than one frame`;
  return verdict('caption-drift', { pass: late < 0, detail, metrics });
}
