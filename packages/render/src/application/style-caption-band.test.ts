import { canvasSize, engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionBandFor } from '../domain/caption-band.js';
import { DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { implicitPresetSet } from '../domain/caption-presets.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';
import { createStyleCaptionBand } from './style-caption-band.js';

const designed: StyleFiles = {
  id: 'big',
  template: { w: 720, h: 1280 },
  slotSchema: {},
  captions: implicitPresetSet({ ...DEFAULT_CAPTION_DESIGN, fontPx: 120, bottomInsetPx: 200 }),
};
const plain: StyleFiles = { id: 'plain', template: {}, slotSchema: {} };
const translation = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
} as const;
const second: StyleFiles = {
  id: 'second',
  template: {},
  slotSchema: {},
  captions: implicitPresetSet({ ...DEFAULT_CAPTION_DESIGN, translation }),
};
const twoLines = {
  ...DEFAULT_CAPTION_DESIGN,
  lines: { kind: 'lines', max: 2, chars: 18 },
} as const;
const oneLine = { ...DEFAULT_CAPTION_DESIGN, lines: { kind: 'lines', max: 1, chars: 18 } } as const;
const withPresets: StyleFiles = {
  id: 'presets',
  template: {},
  slotSchema: {},
  captions: {
    defaultId: 'two-lines',
    presets: new Map([
      ['two-lines', { label: 'Two lines', design: twoLines }],
      ['one-line', { label: 'One line', design: oneLine }],
    ]),
  },
};

const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(['big', 'plain', 'presets', 'second']),
  readStyle: (id) => {
    const style = [designed, plain, withPresets, second].find((s) => s.id === id);
    return Promise.resolve(style ? ok(style) : err(engineError('STYLE_UNKNOWN', 'none')));
  },
};

const band = createStyleCaptionBand({ styles, fallback: DEFAULT_CAPTION_DESIGN });

describe('createStyleCaptionBand', () => {
  it("lays out the style's captions.json on its design canvas", async () => {
    const size = canvasSize('16:9');
    const design = { ...DEFAULT_CAPTION_DESIGN, fontPx: 120, bottomInsetPx: 200 };
    const expected = captionBandFor(size, { designSize: { width: 720, height: 1280 }, design });
    expect(await band('big', '16:9')).toEqual(expected);
  });

  it('uses the fallback design and 9:16 for a style without captions.json or a size', async () => {
    const size = canvasSize('1:1');
    const expected = captionBandFor(size, {
      designSize: canvasSize('9:16'),
      design: DEFAULT_CAPTION_DESIGN,
    });
    expect(await band('plain', '1:1')).toEqual(expected);
  });

  it("uses the plan's preset band: one line is shorter than the default two", async () => {
    const two = await band('presets', '9:16');
    const one = await band('presets', '9:16', { preset: 'one-line' });
    expect(two).toBeDefined();
    expect(one?.height).toBeLessThan(two?.height ?? 0);
  });

  it("applies the plan's tweaks to the band", async () => {
    const plainBand = await band('presets', '9:16');
    const bigger = await band('presets', '9:16', { tweaks: { sizePx: 100 } });
    expect(bigger?.height).toBeGreaterThan(plainBand?.height ?? Infinity);
  });

  it('falls back to the default band for an unknown preset', async () => {
    expect(await band('presets', '9:16', { preset: 'nope' })).toEqual(
      await band('presets', '9:16'),
    );
  });

  it('is undefined for a style it cannot read', async () => {
    expect(await band('nope', '9:16')).toBeUndefined();
  });

  it('adds the translation block only when the plan draws a translation (B20)', async () => {
    const without = await band('second', '9:16');
    expect(await band('second', '9:16', { bilingual: false })).toEqual(without);
    const bilingual = await band('second', '9:16', { bilingual: true });
    // 12 px gap and two rows of round(62 × 1.2) = 74 px.
    expect(bilingual?.height).toBe((without?.height ?? 0) + 160);
    expect(bilingual?.y).toBe((without?.y ?? 0) - 160);
  });
});
