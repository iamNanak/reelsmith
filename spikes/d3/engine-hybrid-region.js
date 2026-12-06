// Spike D3 (throwaway). Hybrid, tuned: only each layer's bounding region crosses from
// CanvasKit to napi, and the caption layer is redrawn only when the highlighted word changes.
// Regions are fixed for the fixture here; the real engine would take them from the Lottie
// layer bounds and the caption layout.
import { createEngine as createCk } from './engine-ck.js';
import { createEngine as createNapi } from './engine-napi.js';
import { W } from './common.js';

const LOTTIE_REGION = [0, 450, W, 500];
const CAPTION_REGION = [0, 1200, W, 420];

export async function createEngine() {
  const ck = await createCk();
  const napi = await createNapi();
  let lastHighlight;

  function layer(draw, region, key) {
    ck.clearTransparent();
    draw();
    napi.layer(ck.readRegion(region), region, key);
  }

  return {
    ...napi,
    name: 'hybrid-region',
    loadLottie: (json) => ck.loadLottie(json),
    lottie: (frame) => layer(() => ck.lottie(frame), LOTTIE_REGION, 'lottie'),
    captions(highlight) {
      if (highlight === lastHighlight) {
        napi.layer(null, CAPTION_REGION, 'captions');
        return;
      }
      lastHighlight = highlight;
      layer(() => ck.captions(highlight), CAPTION_REGION, 'captions');
    },
    textLine(text, y, size) {
      let glyphs = 0;
      layer(
        () => {
          glyphs = ck.textLine(text, y, size);
        },
        [0, 0, W, 1920],
        `text-${y}`,
      );
      return glyphs;
    },
    wasmBytes: ck.wasmBytes,
  };
}
