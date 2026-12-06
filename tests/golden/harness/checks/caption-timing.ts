// Caption timing: hand-made word labels vs the caption events the renderer reports.
import { toOutputMs, type RenderReport, type Timeline } from '@reelsmith/schema';
import { normaliseWord } from '../normalise-text.js';
import { round, skipped, verdict, type CheckResult } from './check-result.js';
import type { WordLabel } from './labels.js';

export type CaptionEvent = RenderReport['captionEvents'][number];

/** A label is matched only to a same-word event starting within this distance. */
const MATCH_WINDOW_MS = 500;
/** A matched word is on time when its caption starts within this distance of the label. */
const ON_TIME_MS = 80;
/** Share of labelled words that must be on time. */
const PASS_SHARE = 0.95;

export interface CaptionMatch {
  readonly label: WordLabel;
  readonly event: CaptionEvent | undefined;
  /** event.startMs - label.startMs; undefined when nothing matched. */
  readonly offsetMs: number | undefined;
}

/**
 * Labels are made on the SOURCE clip once; this moves them to OUTPUT time for one plan.
 * Words that a cut removes, even partly, are dropped.
 */
export function labelsToOutput(labels: readonly WordLabel[], timeline: Timeline): WordLabel[] {
  return labels.flatMap((label) => {
    const startMs = toOutputMs(timeline, label.startMs);
    const endMs = toOutputMs(timeline, label.endMs);
    if (
      startMs === undefined ||
      endMs === undefined ||
      endMs - startMs !== label.endMs - label.startMs
    ) {
      return [];
    }
    return [{ startMs, endMs, text: label.text }];
  });
}

function nearestUnused(
  label: WordLabel,
  events: readonly CaptionEvent[],
  used: ReadonlySet<number>,
): number | undefined {
  const text = normaliseWord(label.text);
  let best: number | undefined;
  let bestDistance = MATCH_WINDOW_MS;
  events.forEach((event, index) => {
    const distance = Math.abs(event.startMs - label.startMs);
    if (used.has(index) || distance > bestDistance || normaliseWord(event.text) !== text) return;
    best = index;
    bestDistance = distance;
  });
  return best;
}

/** Pairs each label with the nearest same-text event within 500 ms; each event is used once. */
export function matchCaptions(
  labels: readonly WordLabel[],
  events: readonly CaptionEvent[],
): CaptionMatch[] {
  const used = new Set<number>();
  return labels.map((label) => {
    const index = nearestUnused(label, events, used);
    const event = index === undefined ? undefined : events[index];
    if (index !== undefined) used.add(index);
    const offsetMs = event === undefined ? undefined : event.startMs - label.startMs;
    return { label, event, offsetMs };
  });
}

function describeMisses(matches: readonly CaptionMatch[]): string {
  const misses = matches
    .filter((match) => match.offsetMs === undefined || Math.abs(match.offsetMs) > ON_TIME_MS)
    .slice(0, 5)
    .map((match) => {
      const at = `"${match.label.text}" at ${String(match.label.startMs)} ms`;
      return match.offsetMs === undefined
        ? `${at} (no caption)`
        : `${at} (${String(match.offsetMs)} ms off)`;
    });
  return misses.length === 0 ? '' : `; first misses: ${misses.join(', ')}`;
}

/** Labels must already be in output time (see labelsToOutput). Unmatched labels count as late. */
export function checkCaptionTiming(
  labels: readonly WordLabel[],
  events: readonly CaptionEvent[],
): CheckResult {
  if (labels.length === 0) return skipped('caption-timing', 'no labelled words to compare');
  const matches = matchCaptions(labels, events);
  const offsets = matches.flatMap((match) =>
    match.offsetMs === undefined ? [] : [match.offsetMs],
  );
  const onTime = offsets.filter((offset) => Math.abs(offset) <= ON_TIME_MS).length;
  const share = onTime / labels.length;
  const pass = share >= PASS_SHARE;
  const metrics = {
    labels: labels.length,
    matched: offsets.length,
    onTimeShare: round(share),
    maxOffsetMs: offsets.reduce((max, offset) => Math.max(max, Math.abs(offset)), 0),
  };
  const summary = `${String(onTime)} of ${String(labels.length)} words within ${String(ON_TIME_MS)} ms (need ${String(PASS_SHARE * 100)}%)`;
  return verdict('caption-timing', { pass, detail: summary + describeMisses(matches), metrics });
}
