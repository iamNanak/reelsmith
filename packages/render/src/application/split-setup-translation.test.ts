import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionBoxFor } from '../domain/caption-box.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import {
  captionLookFor,
  DEFAULT_CAPTION_DESIGN,
  type CaptionLook,
} from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { splitWindows } from './split-setup.js';

/** The split row reads the caption box, which holds the translation block (B20). */
const NINE_SIXTEEN = canvasSize('9:16');
// Three rows of round(100 × 1.2) = 120 px and a 12 px gap: 372 px under the main lines.
const translation = {
  sizePx: 100,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 3,
  color: '#FFFFFF',
  uppercase: false,
} as const;
const layout = frameLayout(NINE_SIXTEEN, NINE_SIXTEEN);
const plain = captionLookFor(layout);
const bilingual = captionLookFor(layout, { ...DEFAULT_CAPTION_DESIGN, translation });
const split = { range: { startMs: 0, endMs: 1000 }, aim: { x: 0.5, y: 0.5 } };

function boxOf(look: CaptionLook) {
  const line = { width: 100, pieces: [] };
  const page: CaptionLayout = {
    fontPx: look.fontPx,
    metrics: { ascent: look.fontPx, capHeight: 0.7 * look.fontPx, descent: 0.2 * look.fontPx },
    issues: [],
    lines: [line, line],
  };
  return captionBoxFor([page], look);
}

describe('splitWindows with a translation', () => {
  it('splits under plain captions but not when the translation lifts them past the middle', () => {
    expect(splitWindows([split], NINE_SIXTEEN, boxOf(plain))[0]?.row).toBe(960);
    expect(boxOf(bilingual)?.y).toBe((boxOf(plain)?.y ?? 0) - 372);
    expect(splitWindows([split], NINE_SIXTEEN, boxOf(bilingual))).toEqual([]);
  });
});
