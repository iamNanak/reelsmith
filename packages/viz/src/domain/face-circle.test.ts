import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { faceCircleCaptionLimit, faceCircleGeometry } from './face-circle.js';
import { allowedArea, captionGapPx, contentBox, layoutOn, safeBox } from './safe-area.js';

describe('faceCircleGeometry', () => {
  it('puts a 410 px circle at y 1356 on 1080x1920, the board ending at 1106', () => {
    expect(faceCircleGeometry(canvasSize('9:16'))).toEqual({
      circle: { x: 335, y: 1356, width: 410, height: 410 },
      boardBottom: 1106,
    });
  });

  it('fits 1080x1350 too', () => {
    const geometry = faceCircleGeometry(canvasSize('4:5'));
    expect(geometry?.circle).toEqual({ x: 335, y: 832, width: 410, height: 410 });
    expect(geometry?.boardBottom).toBe(656);
  });

  it.each(['16:9', '1:1', '4:3'] as const)('is undefined on %s', (canvas) => {
    expect(faceCircleGeometry(canvasSize(canvas))).toBeUndefined();
  });

  it('is undefined when the captions start less than a caption gap below the board', () => {
    const size = canvasSize('9:16');
    // boardBottom 1106 + captionGapPx 97 (half of 77 px text, plus the 58 px entry rise).
    expect(captionGapPx(size)).toBe(97);
    expect(faceCircleGeometry(size, 500)).toBeUndefined();
    expect(faceCircleGeometry(size, 1000)).toBeUndefined();
    expect(faceCircleGeometry(size, 1202)).toBeUndefined();
    expect(faceCircleGeometry(size, 1203)).toBeDefined();
    const portrait = canvasSize('4:5');
    const edge = 656 + captionGapPx(portrait);
    expect(faceCircleGeometry(portrait, edge - 1)).toBeUndefined();
    expect(faceCircleGeometry(portrait, edge)).toBeDefined();
  });
});

describe('faceCircleCaptionLimit', () => {
  it('is the highest caption top that keeps the circle: the board edge plus a caption gap', () => {
    expect(faceCircleCaptionLimit(canvasSize('9:16'))).toBe(1203);
    expect(faceCircleCaptionLimit(canvasSize('4:5'))).toBe(656 + captionGapPx(canvasSize('4:5')));
  });

  it.each(['16:9', '1:1', '4:3'] as const)('is undefined on %s', (canvas) => {
    expect(faceCircleCaptionLimit(canvasSize(canvas))).toBeUndefined();
  });
});

describe('face-circle layout on a canvas', () => {
  const size = canvasSize('9:16');

  it('is kept where the circle fits and falls back to full-screen where it does not', () => {
    expect(layoutOn('face-circle', size)).toBe('face-circle');
    expect(layoutOn('face-circle', canvasSize('16:9'))).toBe('full-screen');
    expect(layoutOn('face-circle', size, { x: 0, y: 400, width: 900, height: 200 })).toBe(
      'full-screen',
    );
  });

  it('has a content box that ends at boardBottom', () => {
    const safe = safeBox(size);
    for (const box of [contentBox('face-circle', size), allowedArea('face-circle', size)]) {
      expect(box).toEqual({ ...safe, height: 1106 - safe.y });
    }
  });
});
