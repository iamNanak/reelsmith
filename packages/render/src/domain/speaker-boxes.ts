import type { TimeRange } from '@reelsmith/schema';
import type { SourceToFrameAt } from './camera-view.js';
import type { FaceSample } from './face-path.js';
import type { Rect, Size } from './geometry.js';

/**
 * Where the speaker is while a visual shows, in frame pixels, from the face track: a head box
 * (the faces seen over the time range, with room for hair and a hijab or headscarf) and a body
 * box below it (shoulders about a face width out on each side, down to the bottom of the
 * frame). A behind-speaker visual is laid out clear of both. Empty when no face was seen.
 */

/** Head room around the face, as shares of the face size. */
const HEAD = { side: 0.4, top: 0.4, bottom: 0.25 };
/** Shoulders reach this many face widths out from the face, from this far below the chin. */
const BODY = { side: 1, top: 0.2 };

interface Span {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The faces seen over the range, in frame pixels, each mapped the way its frame was cut. */
function facesIn(input: SpeakerInput): Span | undefined {
  const { range, toFrame } = input;
  const spans = input.samples.flatMap(({ atMs, box }) => {
    if (box === undefined || atMs < range.startMs || atMs > range.endMs) return [];
    const a = toFrame({ x: box.x, y: box.y }, atMs);
    const b = toFrame({ x: box.x + box.w, y: box.y + box.h }, atMs);
    return a === undefined || b === undefined ? [] : [{ x0: a.x, y0: a.y, x1: b.x, y1: b.y }];
  });
  if (spans.length === 0) return undefined;
  return {
    x0: Math.min(...spans.map((s) => s.x0)),
    y0: Math.min(...spans.map((s) => s.y0)),
    x1: Math.max(...spans.map((s) => s.x1)),
    y1: Math.max(...spans.map((s) => s.y1)),
  };
}

function clamped(span: Span, frame: Size): Rect | undefined {
  const x0 = Math.max(0, Math.round(span.x0));
  const y0 = Math.max(0, Math.round(span.y0));
  const x1 = Math.min(frame.width, Math.round(span.x1));
  const y1 = Math.min(frame.height, Math.round(span.y1));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : undefined;
}

export interface SpeakerInput {
  readonly samples: readonly FaceSample[];
  /** Source ms the visual is on screen for. */
  readonly range: TimeRange;
  /** Source points → frame pixels, the way the footage was cut (camera-view.ts). */
  readonly toFrame: SourceToFrameAt;
  readonly frame: Size;
}

export function speakerBoxes(input: SpeakerInput): Rect[] {
  const face = facesIn(input);
  if (face === undefined) return [];
  const a = { x: face.x0, y: face.y0 };
  const b = { x: face.x1, y: face.y1 };
  const w = b.x - a.x;
  const h = b.y - a.y;
  const head = {
    x0: a.x - HEAD.side * w,
    y0: a.y - HEAD.top * h,
    x1: b.x + HEAD.side * w,
    y1: b.y + HEAD.bottom * h,
  };
  const top = b.y + BODY.top * h;
  const body = {
    x0: a.x - BODY.side * w,
    y0: top,
    x1: b.x + BODY.side * w,
    y1: input.frame.height,
  };
  return [clamped(head, input.frame), clamped(body, input.frame)].filter(
    (box): box is Rect => box !== undefined,
  );
}
