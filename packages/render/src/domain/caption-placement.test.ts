import { describe, expect, it } from 'vitest';
import { sourceToFrameAt } from './camera-view.js';
import { faceSpan, keepCaptionsOffFace } from './caption-placement.js';
import { captionLookFor } from './caption-paint.js';
import { frameLayout } from './frame-layout.js';

/** 16:9 from the 9:16 design: safe box y 0–864, font 50 px, line 65 px, pad 14, bottomY 832. */
const WIDE = { width: 1920, height: 1080 };
const LOOK = captionLookFor(frameLayout(WIDE, { width: 1080, height: 1920 }));
/** A 3:4 portrait clip: cover-fitted to 16:9 it is scaled ×4 and its middle 42% is shown. */
const PORTRAIT = { width: 480, height: 640 };
const CENTRE = sourceToFrameAt({ source: PORTRAIT, frame: WIDE });
const at = (box: { x: number; y: number; w: number; h: number }, atMs = 0) => ({ atMs, box });

describe('faceSpan', () => {
  it('maps face boxes through the cover fit onto frame rows', () => {
    // Source rows 0.35–0.65 → 0.35 × 2560 − 740 = 156 and 0.65 × 2560 − 740 = 924.
    const span = faceSpan([at({ x: 0.3, y: 0.35, w: 0.4, h: 0.3 })], CENTRE);
    expect(span).toEqual({ top: 156, bottom: 924 });
  });

  it('ignores a stray detection (10th / 90th percentile)', () => {
    const steady = Array.from({ length: 19 }, () => at({ x: 0.3, y: 0.35, w: 0.4, h: 0.1 }));
    const stray = at({ x: 0.3, y: 0.6, w: 0.4, h: 0.4 });
    const span = faceSpan([...steady, stray], CENTRE);
    expect(span).toEqual({ top: 156, bottom: 412 });
  });

  it('has no span without boxes', () => {
    expect(faceSpan([], CENTRE)).toBeUndefined();
    expect(faceSpan([{ atMs: 0 }], CENTRE)).toBeUndefined();
  });

  it("maps each face through its own frame's reframe crop", () => {
    // Scaled ×4 to 1920×2560. Frames 0–1 cut from row 100, frames 2–3 from row 900; at 10 fps
    // source 150 ms is frame 1 and 250 ms frame 2. Row 0.35 → 896 − 100 and 896 − 900.
    const crops = [100, 100, 900, 900].map((y) => ({ x: 0, y, width: 1920, height: 2560 }));
    const toFrame = sourceToFrameAt({
      source: PORTRAIT,
      frame: WIDE,
      crops: { list: crops, rate: { num: 10, den: 1 }, toOutputMs: (ms) => ms },
    });
    const box = { x: 0.3, y: 0.35, w: 0.4, h: 0.1 };
    expect(faceSpan([at(box, 150)], toFrame)).toEqual({ top: 796, bottom: 1052 });
    expect(faceSpan([at(box, 250)], toFrame)).toEqual({ top: -4, bottom: 252 });
  });
});

describe('keepCaptionsOffFace', () => {
  it('keeps the style position without a face, or when the face is clear of the captions', () => {
    expect(LOOK.bottomY).toBe(832);
    expect(keepCaptionsOffFace(LOOK, undefined)).toBe(LOOK);
    expect(keepCaptionsOffFace(LOOK, { top: 100, bottom: 600 })).toBe(LOOK);
  });

  it('moves the captions just below the face when the safe box has room', () => {
    // 2 lines × 65 px = 130 px under the chin at 600 + 14 px gap → bottom 744 ≤ 864.
    expect(keepCaptionsOffFace(LOOK, { top: 200, bottom: 720 }).bottomY).toBe(720 + 14 + 130);
    expect(keepCaptionsOffFace(LOOK, { top: 100, bottom: 700 }).bottomY).toBe(844);
  });

  it('moves them just above the face when there is no room below', () => {
    expect(keepCaptionsOffFace(LOOK, { top: 300, bottom: 924 }).bottomY).toBe(300 - 14);
  });

  it('leaves them in place when the face fills the safe box', () => {
    expect(keepCaptionsOffFace(LOOK, { top: 60, bottom: 1000 })).toBe(LOOK);
  });

  it("uses the preset's line count for the caption block height", () => {
    const one = { ...LOOK, lines: { kind: 'lines', max: 1, chars: 18 } } as const;
    // 1 line fits under the chin (780 + 14 + 65 = 859 ≤ 864); two lines would not and go above.
    expect(keepCaptionsOffFace(one, { top: 200, bottom: 780 }).bottomY).toBe(780 + 14 + 65);
  });
});
