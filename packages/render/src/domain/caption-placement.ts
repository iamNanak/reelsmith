import type { SourceToFrameAt } from './camera-view.js';
import { maxLinesOf } from './caption-axes.js';
import type { CaptionLook } from './caption-paint.js';
import { translationReservePx } from './caption-translation-paint.js';
import type { FaceSample } from './face-path.js';

/**
 * Keeps captions off the speaker's face on canvases that crop the footage hard (a portrait
 * clip cover-fitted to 16:9 shows only its middle band, so the face fills the frame and the
 * usual caption band lands on the mouth). Captions stay fixed for the whole render, so the face
 * is taken as the band it covers over the clip: the 10th-percentile top to the
 * 90th-percentile bottom of the face boxes (a stray detection does not move the captions).
 * The captions move only when that band overlaps them: just below the face if the safe box has
 * room, else just above it, else they stay where the style puts them.
 */
export interface FaceSpan {
  /** Frame pixels. */
  readonly top: number;
  readonly bottom: number;
}

function percentile(sorted: readonly number[], share: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))));
  return sorted[index] ?? 0;
}

/**
 * The face band on the frame in whole pixels, from face-track samples (boxes as fractions of
 * the source), each mapped the way its own frame was cut (`toFrame`). Samples no output frame
 * shows count only under the centre crop, which maps every moment alike.
 */
export function faceSpan(
  samples: readonly FaceSample[],
  toFrame: SourceToFrameAt,
): FaceSpan | undefined {
  const rows = samples.flatMap(({ atMs, box }) => {
    if (box === undefined) return [];
    const top = toFrame({ x: 0, y: box.y }, atMs);
    const bottom = toFrame({ x: 0, y: box.y + box.h }, atMs);
    if (top === undefined || bottom === undefined) return [];
    return [{ top: Math.round(top.y), bottom: Math.round(bottom.y) }];
  });
  if (rows.length === 0) return undefined;
  const tops = rows.map((row) => row.top).sort((a, b) => a - b);
  const bottoms = rows.map((row) => row.bottom).sort((a, b) => a - b);
  return { top: percentile(tops, 0.1), bottom: percentile(bottoms, 0.9) };
}

/**
 * Height of the tallest caption page (the look's line count, plus the translation block under
 * it when the look draws one), frame pixels.
 */
function blockHeight(look: CaptionLook): number {
  const main = maxLinesOf(look.lines) * Math.round(look.fontPx * look.lineHeight);
  return main + translationReservePx(look.translation);
}

/** The top of the caption band: where the tallest page starts, frame pixels. */
export function captionBlockTop(look: CaptionLook): number {
  return look.bottomY - blockHeight(look);
}

/** The look with `bottomY` moved off the face band, when it covers the caption band. */
export function keepCaptionsOffFace(look: CaptionLook, face: FaceSpan | undefined): CaptionLook {
  if (face === undefined) return look;
  const block = blockHeight(look);
  const gap = look.padPx;
  const overlaps = face.bottom + gap > look.bottomY - block && face.top - gap < look.bottomY;
  if (!overlaps) return look;
  const safeTop = look.safeBox.y;
  const safeBottom = look.safeBox.y + look.safeBox.height;
  const below = face.bottom + gap + block;
  if (below <= safeBottom) return { ...look, bottomY: Math.round(below) };
  const above = face.top - gap;
  if (above - block >= safeTop) return { ...look, bottomY: Math.round(above) };
  return look;
}
