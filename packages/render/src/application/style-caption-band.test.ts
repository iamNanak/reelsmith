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

const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(['big', 'plain']),
  readStyle: (id) => {
    const style = [designed, plain].find((s) => s.id === id);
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

  it('is undefined for a style it cannot read', async () => {
    expect(await band('nope', '9:16')).toBeUndefined();
  });
});
