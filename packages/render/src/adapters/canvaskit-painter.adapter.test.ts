import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  fixtureCueLottie,
  FULL_FRAME,
  layerPainterContract,
} from '../../test/contract/layer-painter.contract.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { planCueFonts } from '../domain/lottie-fonts.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

async function bundledFonts() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return fonts.value;
}

const createReal = async (size = canvasSize('9:16')) =>
  createCanvasKitPainter({ fonts: await bundledFonts(), size });

layerPainterContract('fake', () => Promise.resolve(createFakePainter()));
layerPainterContract('canvaskit', () => createReal());

describe('canvaskit painter', () => {
  it('moves only the cue bounding box, not the whole frame', async () => {
    const cue = (await createReal()).loadCue({
      lottie: fixtureCueLottie(),
      fonts: {},
      dest: FULL_FRAME,
    });
    if (!cue.ok) throw new Error(cue.error.message);
    const box = cue.value.paint(30)?.box;
    expect(box).toBeDefined();
    expect((box?.width ?? 0) * (box?.height ?? 0)).toBeLessThan((1080 * 1920) / 3);
  });

  it('shapes Devanagari and emoji with bundled fonts, never tofu', async () => {
    const painter = await createReal();
    expect(painter.missingGlyphs('क्षत्रिय र्क किसी 👨‍👩‍👧 ❤️‍🔥')).toEqual([]);
  });

  it('draws a Devanagari slot word with the bundled Devanagari font, not tofu', async () => {
    const painter = await createReal();
    const bundled = await bundledFonts();
    const ink = (word: string) => {
      const injected = injectSlots(fixtureCueLottie(), { texts: { hero: word }, colors: {} });
      if (!injected.ok) throw new Error(injected.error.message);
      const plan = planCueFonts(injected.value, new Set());
      const fonts: Record<string, Uint8Array> = {};
      for (const [name, source] of Object.entries(plan.fonts)) {
        const role = source.from === 'bundled' ? source.role : 'latin';
        const bytes = bundled.find((font) => font.role === role)?.bytes;
        if (bytes !== undefined) fonts[name] = bytes;
      }
      const cue = painter.loadCue({ lottie: plan.lottie, fonts, dest: FULL_FRAME });
      if (!cue.ok) throw new Error(cue.error.message);
      return Buffer.from(cue.value.paint(30)?.data ?? []).toString('base64');
    };
    // U+E000 is private-use: every font draws it as the notdef box. Three Devanagari letters
    // drawn as notdef would give the same pixels as three U+E000.
    expect(ink('कखग')).not.toBe(ink('\uE000\uE000\uE000'));
  });

  it('fails FONT_MISSING when the fonts folder is wrong', async () => {
    const provider = createFsFontProvider({ stylesDir: '/x', fontsDir: '/nonexistent' });
    const fonts = await provider.bundled();
    expect(fonts.ok ? undefined : fonts.error.code).toBe('FONT_MISSING');
  });
});
