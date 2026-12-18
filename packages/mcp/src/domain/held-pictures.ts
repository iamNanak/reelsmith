import { resolveAnchor, type EditPlan, type TimeRange, type Timeline } from '@reelsmith/schema';

/** viz and B-roll motion: a picture enters 200 ms before its words and holds 800 ms after. */
const LEAD_MS = 200;
const HOLD_MS = 800;
/**
 * B-roll layouts that fill the frame (a collage fills it above the captions), so a still
 * picture is all there is to see.
 */
const FILLING_BROLL: ReadonlySet<string> = new Set(['full', 'fit', 'collage']);

/**
 * Output ranges where the plan holds a full-screen card or picture. A still frame there is
 * the design, not a stalled video, so the output QA does not call it frozen.
 */
export function heldPictureRanges(plan: EditPlan, timeline: Timeline): TimeRange[] {
  const anchors = [
    ...(plan.visuals ?? []).filter((v) => v.layout === 'full-screen').map((v) => v.anchor),
    ...(plan.broll ?? []).filter((b) => FILLING_BROLL.has(b.layout)).map((b) => b.anchor),
  ];
  return anchors.flatMap((anchor) => {
    const range = resolveAnchor(timeline, anchor);
    if (range === undefined) return [];
    const endMs = Math.min(timeline.durationMs, range.endMs + HOLD_MS);
    return [{ startMs: Math.max(0, range.startMs - LEAD_MS), endMs }];
  });
}
