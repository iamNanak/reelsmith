import type { FrameRate } from '@reelsmith/schema';
import { captionAt } from '../domain/caption-frame.js';
import { captionHiddenAt } from '../domain/caption-hidden.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import { firstFrameAtOrAfter, frameStartMs } from '../domain/frame-clock.js';
import type { ContextFn, FramePasses, PassInput, VisualPair } from './frame-pass-types.js';
import type { CaptionPass } from './passes/overlay-passes.js';
import { stageAt } from './stage-setup.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * A draft range draws only some frames, but a few things are decided on the first frame the
 * full render shows them: a caption page's scrim is measured on its first scrim frame, and a
 * video visual's reader starts at its first frame. Those frames are warmed (never drawn) first.
 */

export interface ScrimClock {
  readonly pages: readonly CaptionPage[];
  readonly rate: FrameRate;
  /** True where the caption pass draws a scrim: not hidden, no stage, not on white. */
  readonly scrimAt: (atMs: number) => boolean;
}

interface Span {
  readonly first: number;
  readonly last: number;
}

/** The first frame whose start is at or after `ms`, exactly as `startMs <= atMs` tests. */
function firstFrameFrom(rate: FrameRate, ms: number): number {
  let frame = firstFrameAtOrAfter(rate, ms);
  while (frameStartMs(rate, frame) < ms) frame += 1;
  return frame;
}

const overlaps = (range: { startMs: number; endMs: number }, fromMs: number, toMs: number) =>
  range.startMs <= toMs && range.endMs > fromMs;

/** Page `p`'s first frame up to `last` that shows it with a scrim (the full render measures it there). */
function scrimFrameOf(clock: ScrimClock, p: number, last: number): number | undefined {
  const { pages, rate } = clock;
  const page = pages[p];
  if (page === undefined) return undefined;
  for (let frame = firstFrameFrom(rate, page.startMs); frame <= last; frame += 1) {
    const atMs = frameStartMs(rate, frame);
    if (atMs >= page.endMs) return undefined;
    if (captionAt(pages, atMs)?.pageIndex === p && clock.scrimAt(atMs)) return frame;
  }
  return undefined;
}

/** The scrim frame of each page on screen in [first, last] (it may lie before `first`). */
export function firstScrimFrames(clock: ScrimClock, span: Span): number[] {
  const fromMs = frameStartMs(clock.rate, span.first);
  const toMs = frameStartMs(clock.rate, span.last);
  return clock.pages.flatMap((page, p) => {
    if (!overlaps(page, fromMs, toMs)) return [];
    const frame = scrimFrameOf(clock, p, span.last);
    return frame === undefined ? [] : [frame];
  });
}

/** The first frame of each `video` visual on screen in [first, last]. */
export function videoVisualStarts(
  scheduled: readonly ScheduledVisual[],
  span: Span & { readonly rate: FrameRate },
): number[] {
  const fromMs = frameStartMs(span.rate, span.first);
  const toMs = frameStartMs(span.rate, span.last);
  return scheduled
    .filter((item) => item.visual.template === 'video' && overlaps(item.window, fromMs, toMs))
    .map((item) => firstFrameFrom(span.rate, item.window.startMs));
}

/** Decodes every video B-roll frame both visual passes draw at output frame `index`. */
export async function loadClips(input: PassInput, visuals: VisualPair, index: number) {
  const clips = input.visuals?.clips;
  if (visuals === undefined || clips === undefined) return;
  const atMs = frameStartMs(input.rate, index);
  const requests = [...visuals.behind.clipRequests(atMs), ...visuals.front.clipRequests(atMs)];
  await clips.load(requests, input.rate);
}

/** Where the caption pass draws a scrim, as CaptionPass and withStage decide it. */
function scrimClockOf(input: PassInput): ScrimClock {
  const { pages, hiddenRanges = [], whiteRanges = [] } = input.captions;
  const stages = input.maskReady ? (input.stages?.scheduled ?? []) : [];
  const scrimAt = (atMs: number) =>
    !captionHiddenAt(hiddenRanges, atMs) &&
    stageAt(stages, atMs) === undefined &&
    !whiteRanges.some((r) => r.startMs <= atMs && atMs < r.endMs);
  return { pages, rate: input.rate, scrimAt };
}

export interface WarmRequest {
  readonly input: PassInput;
  readonly context: ContextFn;
  readonly caption: CaptionPass;
  readonly visuals: VisualPair;
}

/** The frames a draft range warms before drawing, and how one is warmed. */
export function warmOf(req: WarmRequest): Pick<FramePasses, 'warmIndices' | 'warm'> {
  const { input, context, caption, visuals } = req;
  const clock = scrimClockOf(input);
  const scheduled = input.visuals?.scheduled ?? [];
  const warmIndices = (indices: readonly number[]): number[] => {
    const first = indices[0];
    const last = indices.at(-1);
    if (first === undefined || last === undefined) return [];
    const span = { first, last };
    const scrims = firstScrimFrames(clock, span);
    const videos = videoVisualStarts(scheduled, { ...span, rate: input.rate });
    const drawn = new Set(indices);
    const wanted = new Set([...scrims, ...videos].filter((index) => !drawn.has(index)));
    return [...wanted].sort((a, b) => a - b);
  };
  const warm = async (frame: Parameters<ContextFn>[0], index: number): Promise<void> => {
    await loadClips(input, visuals, index);
    const plain = context(frame, index);
    const shown = input.transitions?.apply(frame, plain) ?? { frame, ctx: plain };
    caption.warmScrim(shown.frame, shown.ctx);
  };
  return { warmIndices, warm };
}
