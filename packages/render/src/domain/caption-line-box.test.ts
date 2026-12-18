import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionLineBox } from './caption-line-box.js';
import { captionLookFor, captionTextArea } from './caption-paint.js';
import { frameLayout } from './frame-layout.js';

const look = captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16')));
const metrics = { ascent: 88, capHeight: 62, descent: 18 };
const pitch = Math.round(88 * look.lineHeight);
const unit = (words: number[], text: string) => ({
  words,
  text,
  emphasis: false,
  startMs: 900,
  endMs: 1100,
  highlightEndMs: 1100,
});

describe('captionLineBox', () => {
  it('a word split across lines uses the last line holding it (its real end)', () => {
    const long = unit([3], 'Unbelievable');
    const before = unit([2], 'So');
    const layout = {
      fontPx: 88,
      metrics,
      issues: [],
      lines: [
        { width: 300, pieces: [{ unit: before, text: 'So', x: 100, width: 300 }] },
        { width: 400, pieces: [{ unit: long, text: 'Unbelie-', x: 50, width: 400 }] },
        { width: 250, pieces: [{ unit: long, text: 'vable', x: 120, width: 250 }] },
      ],
    };
    const box = captionLineBox(layout, look, { moment: { unit: long, popScale: 1 }, word: 3 });
    expect(box).toEqual({
      x: Math.round(captionTextArea(look).x + 120),
      y: look.bottomY - pitch,
      width: 250,
      height: pitch,
    });
  });

  it("a one-word page (the 'word' line rule) gives that single line", () => {
    const only = unit([7], 'Wow');
    const layout = {
      fontPx: 88,
      metrics,
      issues: [],
      lines: [{ width: 180, pieces: [{ unit: only, text: 'Wow', x: 200, width: 180 }] }],
    };
    const box = captionLineBox(layout, look, { moment: { unit: only, popScale: 1 }, word: 7 });
    expect(box).toEqual({
      x: Math.round(captionTextArea(look).x + 200),
      y: look.bottomY - pitch,
      width: 180,
      height: pitch,
    });
  });
});
