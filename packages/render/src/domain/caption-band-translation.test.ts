import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { TranslationDesign } from './caption-axes.js';
import { captionBandFor } from './caption-band.js';
import { captionBoxFor } from './caption-box.js';
import type { CaptionLayout } from './caption-layout.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from './caption-paint.js';
import { captionBlockTop, keepCaptionsOffFace } from './caption-placement.js';
import type { TranslationLayout } from './caption-translation-layout.js';
import { frameLayout } from './frame-layout.js';
import { isInsideBox } from './geometry.js';

/** Band, caption block and face avoidance count the translation block (B19). */
const NINE_SIXTEEN = canvasSize('9:16');
const TRANSLATION: TranslationDesign = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
};
const BILINGUAL = { ...DEFAULT_CAPTION_DESIGN, translation: TRANSLATION };
// Rows of round(62 × 1.2) = 74 px: the block is 12 + 2 × 74 = 160 px on the design canvas.
const RESERVE = 160;
const styleOf = (design: typeof DEFAULT_CAPTION_DESIGN) => ({ designSize: NINE_SIXTEEN, design });

function fullPage(fontPx: number, translation?: TranslationLayout): CaptionLayout {
  const line = { width: 100, pieces: [] };
  const page = {
    fontPx,
    metrics: { ascent: 1.5 * fontPx, capHeight: 1.5 * fontPx, descent: 0.3 * fontPx },
    issues: [],
    lines: [line, line],
  };
  return translation === undefined ? page : { ...page, translation };
}

/** A two-line translation at the look's translation size (layout never goes above it). */
function twoLines(fontPx: number): TranslationLayout {
  return {
    fontPx,
    metrics: { ascent: fontPx, capHeight: 0.7 * fontPx, descent: 0.2 * fontPx },
    tooLong: false,
    lines: [
      { text: 'a', x: 0, width: 10 },
      { text: 'b', x: 0, width: 10 },
    ],
  };
}

describe('captionBandFor with a translation', () => {
  it('is taller by the translation block and keeps its bottom', () => {
    const plain = captionBandFor(NINE_SIXTEEN, styleOf(DEFAULT_CAPTION_DESIGN));
    const bilingual = captionBandFor(NINE_SIXTEEN, styleOf(BILINGUAL));
    expect(bilingual.y).toBe(plain.y - RESERVE);
    expect(bilingual.y + bilingual.height).toBe(plain.y + plain.height);
  });

  it.each(CanvasSchema.options)('holds every page render boxes on %s', (canvas) => {
    const size = canvasSize(canvas);
    const look = captionLookFor(frameLayout(size, NINE_SIXTEEN), BILINGUAL);
    const band = captionBandFor(size, styleOf(BILINGUAL));
    const second = twoLines(look.translation?.fontPx ?? 0);
    for (const page of [fullPage(look.fontPx, second), fullPage(look.fontPx)]) {
      const box = captionBoxFor([page], look);
      expect(box !== undefined && isInsideBox(box, band)).toBe(true);
    }
  });
});

describe('caption block with a translation', () => {
  const layout = frameLayout(NINE_SIXTEEN, NINE_SIXTEEN);
  const plain = captionLookFor(layout);
  const bilingual = captionLookFor(layout, BILINGUAL);

  it('starts above the translation block (cue anchors keep clear of it)', () => {
    expect(captionBlockTop(bilingual)).toBe(captionBlockTop(plain) - RESERVE);
  });

  it('moves the whole block off a face that only the translation block reaches', () => {
    // Two main lines of 130 px end at 1480 - 160 = 1320, so they start at 1060.
    const face = { top: 900, bottom: 1480 - 260 - 24 - 20 };
    expect(keepCaptionsOffFace(plain, face)).toBe(plain);
    const moved = keepCaptionsOffFace(bilingual, face);
    expect(moved.bottomY).toBe(900 - bilingual.padPx);
    expect(captionBlockTop(moved)).toBeGreaterThanOrEqual(bilingual.safeBox.y);
  });
});
