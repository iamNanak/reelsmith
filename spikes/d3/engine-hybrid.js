// Spike D3 (throwaway). Hybrid: @napi-rs/canvas composites (native, fast blending);
// CanvasKit draws the Lottie cue and the captions onto a transparent layer (bundled fonts,
// full shaping), which napi then blends in like any other RGBA layer.
import { createEngine as createCk } from './engine-ck.js';
import { createEngine as createNapi } from './engine-napi.js';

export async function createEngine() {
  const ck = await createCk();
  const napi = await createNapi();

  function layer(draw) {
    ck.clearTransparent();
    draw();
    napi.speaker(ck.read());
  }

  return {
    ...napi,
    name: 'hybrid',
    loadLottie: (json) => ck.loadLottie(json),
    lottie: (frame) => layer(() => ck.lottie(frame)),
    captions: (highlight) => layer(() => ck.captions(highlight)),
    textLine(text, y, size) {
      let glyphs = 0;
      layer(() => {
        glyphs = ck.textLine(text, y, size);
      });
      return glyphs;
    },
    wasmBytes: ck.wasmBytes,
  };
}
