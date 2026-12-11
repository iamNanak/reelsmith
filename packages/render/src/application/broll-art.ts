import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import { enlargement } from '../domain/broll-layout.js';
import { playableTrimMs, type BrollMedia, type BrollMediaMap } from '../domain/broll-media.js';
import { firstFrameAtOrAfter, frameIndexAtMs } from '../domain/frame-clock.js';
import type { Size } from '../domain/geometry.js';
import type { DecodedPicture } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';

export interface BrollArt {
  readonly picture: DecodedPicture;
  readonly backdrop?: RgbaImage;
  /** A clip frame: a new image every frame, drawn through one reused upload (reuseKey). */
  readonly clip?: true;
}

export interface WantedArt {
  readonly id: string;
  readonly box: Size;
  readonly mode: 'cover' | 'contain';
  /** Fit layouts: the blurred copy that fills the frame behind the picture. */
  readonly backdrop?: { readonly size: Size; readonly blurPx: number; readonly darken: number };
  /** Output ms the picture is drawn: its window plus any back-to-back hold after it. */
  readonly range: TimeRange;
  /** Clips only: where in the clip the window starts (the item's trimStartMs). */
  readonly trimStartMs?: number;
  /** Cover clips only: the item's focus, which the clip reader crops around. */
  readonly focus?: { readonly x: number; readonly y: number };
}

/** The most the decoder is asked for: twice the box's long side. */
const CAP_FACTOR = 2;

/**
 * Cover needs the picture scaled so it fills the box; contain only needs it to fit. The decoder
 * never scales up, so a small picture comes back whole.
 */
export function decodeTarget(image: Size, box: Size, mode: 'cover' | 'contain'): Size {
  if (mode === 'contain') return box;
  const scale = Math.min(1, enlargement(image, box, 'cover'));
  const whole = { width: Math.ceil(image.width * scale), height: Math.ceil(image.height * scale) };
  const cap = CAP_FACTOR * Math.max(box.width, box.height);
  const shrink = Math.min(1, cap / Math.max(whole.width, whole.height));
  const capped = {
    width: Math.ceil(whole.width * shrink),
    height: Math.ceil(whole.height * shrink),
  };
  // The decoder fits inside maxSize keeping the aspect and never scales up, so a cap that would
  // leave either side smaller than the box (a 20000x1000 panorama) is skipped: covering the box
  // matters more than the memory saved. Asking for at least the box size costs nothing.
  const short =
    capped.width < Math.min(whole.width, box.width) ||
    capped.height < Math.min(whole.height, box.height);
  const size = short ? whole : capped;
  return { width: Math.max(size.width, box.width), height: Math.max(size.height, box.height) };
}

const size = (s: Size): string => `${String(s.width)}x${String(s.height)}`;

/** One decoder call: the picture or backdrop for one decode key, shared by the items using it. */
export interface ArtCall {
  readonly key: string;
  /** Output ms of the first draw of any item using it, and the end of the last. */
  readonly fromMs: number;
  readonly untilMs: number;
}

/** What one wanted picture decodes: the picture key, and the backdrop key for a fit. */
export interface ArtPlan {
  readonly want: WantedArt;
  readonly path: string;
  readonly target: Size;
  readonly pictureKey: string;
  readonly backdropKey?: string;
  /** A video or animated picture: read by a clip reader, one per item, never shared. */
  readonly clip?: { readonly trimStartMs: number; readonly loop: boolean; readonly frames: number };
}

function problem(code: string, message: string, hint: string): EngineError {
  return engineError(code, message, hint);
}

/**
 * A clip's reader plan: the box as is (the reader fits the clip into it), and one image per
 * output frame from frameIndexAtMs(range start) up to the last frame starting before its end.
 * The trim is clamped to one frame before the clip's end, so FFmpeg never seeks past its last
 * frame (validate-broll reports such a trim as BROLL_TRIM_PAST_END).
 */
function clipPlan(want: WantedArt, found: BrollMedia, rate: FrameRate): ArtPlan {
  const { range } = want;
  const frames = firstFrameAtOrAfter(rate, range.endMs) - frameIndexAtMs(rate, range.startMs);
  const loop = found.animated === true;
  const trimStartMs = loop ? 0 : playableTrimMs(found, want.trimStartMs ?? 0);
  const clip = { trimStartMs, loop, frames };
  return { want, path: found.path, target: want.box, pictureKey: `clip|${want.id}`, clip };
}

function picturePlan(want: WantedArt, found: BrollMedia): ArtPlan {
  const target = decodeTarget(found, want.box, want.mode);
  const pictureKey = `${found.path}|${size(target)}`;
  const { backdrop } = want;
  const backdropKey =
    backdrop === undefined
      ? undefined
      : `${pictureKey}|${size(backdrop.size)}|${String(backdrop.blurPx)}|${String(backdrop.darken)}`;
  const base = { want, path: found.path, target, pictureKey };
  return backdropKey === undefined ? base : { ...base, backdropKey };
}

/**
 * The decode plan of every wanted picture or clip, checked before anything is decoded:
 * BROLL_MEDIA_MISSING (a wiring bug) fails here, before frame 0.
 */
export function planBrollArt(
  wanted: readonly WantedArt[],
  media: BrollMediaMap,
  rate: FrameRate,
): Result<ArtPlan[], EngineError> {
  const plans: ArtPlan[] = [];
  for (const want of wanted) {
    const found = media[want.id];
    if (found === undefined) {
      const why = `B-roll "${want.id}" has no media facts.`;
      return err(problem('BROLL_MEDIA_MISSING', why, 'This is a wiring bug.'));
    }
    plans.push(found.kind === 'video' ? clipPlan(want, found, rate) : picturePlan(want, found));
  }
  return ok(plans);
}

/**
 * Each picture decode key once, with the span from its first item's start to its last item's
 * end. Clips have no shared calls: each item reads its own window.
 */
export function artCalls(plans: readonly ArtPlan[]): Map<string, ArtCall> {
  const calls = new Map<string, ArtCall>();
  const add = (key: string, range: TimeRange) => {
    const had = calls.get(key);
    const fromMs = Math.min(had?.fromMs ?? Infinity, range.startMs);
    const untilMs = Math.max(had?.untilMs ?? -Infinity, range.endMs);
    calls.set(key, { key, fromMs, untilMs });
  };
  for (const plan of plans) {
    if (plan.clip !== undefined) continue;
    add(plan.pictureKey, plan.want.range);
    if (plan.backdropKey !== undefined) add(plan.backdropKey, plan.want.range);
  }
  return calls;
}
