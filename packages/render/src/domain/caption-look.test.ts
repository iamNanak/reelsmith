import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { parseCaptionLook } from './caption-look.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from './caption-paint.js';
import { frameLayout } from './frame-layout.js';
import { isInsideBox } from './geometry.js';

const DESIGN_9X16 = { width: 1080, height: 1920 };
const ctx = {
  styleId: 'neon',
  fontFiles: ['Anton-Regular.ttf', 'Other.otf'],
  designSize: DESIGN_9X16,
};

const draft = {
  font: 'fonts/Anton-Regular.ttf',
  sizePx: 96,
  lineHeight: 1.15,
  color: '#FFFFFF',
  highlightColor: '#C6FF00',
  emphasisColor: '#FFD400',
  stroke: { color: '#000000', widthPx: 6 },
  bottomY: 1480,
  uppercase: false,
};

function omit(json: Record<string, unknown>, ...keys: string[]) {
  return Object.fromEntries(Object.entries(json).filter(([key]) => !keys.includes(key)));
}

function parse(json: unknown) {
  return parseCaptionLook(json, ctx);
}

function errorOf(json: unknown) {
  const result = parse(json);
  if (result.ok) throw new Error('expected an error');
  return result.error;
}

describe('parseCaptionLook', () => {
  it('turns the drafted captions.json into a caption design in design pixels', () => {
    expect(parse(draft)).toEqual({
      ok: true,
      value: {
        ...DEFAULT_CAPTION_DESIGN,
        fontFamily: 'Anton-Regular',
        fontPx: 96,
        lineHeight: 1.15,
        // The 9:16 safe box ends at y 1536, so bottomY 1480 is 56 px above it.
        bottomInsetPx: 56,
        textColor: '#FFFFFF',
        highlightColor: '#C6FF00',
        emphasisColor: '#FFD400',
        stroke: { color: '#000000', widthPx: 6 },
        // The stroke grows the text, so the caption box grows by its width.
        padPx: DEFAULT_CAPTION_DESIGN.padPx + 6,
        uppercase: false,
      },
    });
  });

  it('leaves the optional fields out when they are absent', () => {
    const look = parse({ ...omit(draft, 'emphasisColor', 'stroke'), uppercase: true });
    expect(look.ok && look.value).toMatchObject({ uppercase: true, padPx: 24 });
    expect(look.ok && 'stroke' in look.value).toBe(false);
    expect(look.ok && 'emphasisColor' in look.value).toBe(false);
  });

  it('treats a stroke of width 0 as no stroke', () => {
    const look = parse({ ...draft, stroke: { color: '#000000', widthPx: 0 } });
    expect(look.ok && 'stroke' in look.value).toBe(false);
    expect(look.ok && look.value.padPx).toBe(24);
  });

  it('accepts #RRGGBBAA colours and .otf fonts', () => {
    const look = parse({ ...draft, color: '#ffffff80', font: 'fonts/Other.otf' });
    expect(look.ok && [look.value.textColor, look.value.fontFamily]).toEqual([
      '#ffffff80',
      'Other',
    ]);
  });

  it('rejects a file that is not an object', () => {
    expect(errorOf([draft])).toMatchObject({ code: 'CAPTIONS_INVALID' });
  });

  it('rejects an unknown key with a did-you-mean', () => {
    expect(errorOf({ ...draft, highlightColour: '#000000' })).toMatchObject({
      code: 'CAPTIONS_INVALID',
      message: expect.stringContaining('highlightColour') as unknown,
      hint: 'Did you mean `highlightColor`?',
    });
  });

  it('rejects a missing required field', () => {
    expect(errorOf(omit(draft, 'bottomY')).message).toContain('bottomY');
  });

  it.each([
    ['color', { color: 'white' }],
    ['highlightColor', { highlightColor: '#C6FF0' }],
    ['emphasisColor', { emphasisColor: '#GGGGGG' }],
    ['stroke.color', { stroke: { color: 'black', widthPx: 2 } }],
    ['stroke.widthPx', { stroke: { color: '#000000', widthPx: -1 } }],
    ['stroke.size', { stroke: { color: '#000000', widthPx: 2, size: 1 } }],
    ['stroke', { stroke: 'thick' }],
    ['sizePx', { sizePx: 76 }],
    ['sizePx', { sizePx: '96' }],
    ['lineHeight', { lineHeight: 0 }],
    ['uppercase', { uppercase: 'yes' }],
    ['bottomY', { bottomY: 1537 }],
    // Two lines of 96 × 1.15 → 110 px each need 220 px above the bottom edge.
    ['bottomY', { bottomY: 219 }],
    ['font', { font: 'Anton-Regular.ttf' }],
    ['font', { font: 'fonts/../Anton-Regular.ttf' }],
    ['font', { font: 'fonts/Anton-Regular.woff2' }],
  ])('rejects a bad %s with its field path', (path, patch) => {
    const error = errorOf({ ...draft, ...patch });
    expect(error.code).toBe('CAPTIONS_INVALID');
    expect(error.message).toContain(`captions.json ${path} `);
    expect(error.message).toContain('Style "neon"');
  });

  it('reports a font file missing from the style fonts as FONT_MISSING', () => {
    expect(errorOf({ ...draft, font: 'fonts/Bebas.ttf' })).toMatchObject({
      code: 'FONT_MISSING',
      message: expect.stringContaining('fonts/Bebas.ttf') as unknown,
    });
  });

  it("checks sizes and bottomY on the style's own design canvas", () => {
    // A 4:5 design (1080 × 1350): safe box bottom 1080, smallest text 54 px.
    const square = { ...ctx, designSize: { width: 1080, height: 1350 } };
    const ok45 = parseCaptionLook({ ...draft, sizePx: 60, bottomY: 1000 }, square);
    expect(ok45.ok && ok45.value.bottomInsetPx).toBe(80);
    const low = parseCaptionLook({ ...draft, bottomY: 1100 }, square);
    expect(low.ok ? undefined : low.error.message).toContain('bottomY');
    const small = parseCaptionLook({ ...draft, sizePx: 53 }, square);
    expect(small.ok ? undefined : small.error.message).toContain('at least 54');
  });

  it.each(CanvasSchema.options)('scales a captions.json look onto the %s canvas', (canvas) => {
    const design = parse(draft);
    if (!design.ok) throw new Error(design.error.message);
    const layout = frameLayout(canvasSize(canvas), DESIGN_9X16);
    const look = captionLookFor(layout, design.value);
    expect(look.fontPx).toBeGreaterThanOrEqual(layout.minTextPx);
    // The bottom edge stays inside this canvas's safe box, with room for two lines above it.
    const lines = 2 * Math.round(look.fontPx * look.lineHeight);
    const block = { x: layout.safeBox.x, y: look.bottomY - lines, width: 1, height: lines };
    expect(isInsideBox(block, layout.safeBox)).toBe(true);
    expect(look.stroke?.widthPx).toBe(Math.max(1, Math.round(6 * layout.designScale)));
    expect(look).toMatchObject({ uppercase: false, fontFamily: 'Anton-Regular' });
  });
});
