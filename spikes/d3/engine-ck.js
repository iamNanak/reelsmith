// Spike D3 (throwaway). CanvasKit (Skia WASM, CPU raster) engine for the shared test runner.
import { createRequire } from 'node:module';
import { CAPTION_WORDS, H, W, fontBytes } from './common.js';

const require = createRequire(import.meta.url);
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const FONTS = {
  'RS Sans': 'NotoSans-Bold.ttf',
  'RS Devanagari': 'NotoSansDevanagari-Bold.ttf',
  'RS Emoji': 'NotoColorEmoji.ttf',
};
const FAMILIES = ['RS Sans', 'RS Devanagari', 'RS Emoji'];

async function init() {
  const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit.js');
  const CK = await CanvasKitInit();
  const provider = CK.TypefaceFontProvider.Make();
  for (const [family, file] of Object.entries(FONTS)) {
    provider.registerFont(ab(fontBytes(file)), family);
  }
  const lottieAssets = {
    'NotoSans-Bold': ab(fontBytes('NotoSans-Bold.ttf')),
    'NotoSansDevanagari-Bold': ab(fontBytes('NotoSansDevanagari-Bold.ttf')),
  };
  const surface = CK.MakeSurface(W, H);
  return {
    CK,
    provider,
    lottieAssets,
    surface,
    canvas: surface.getCanvas(),
    out: CK.Malloc(Uint8Array, W * H * 4),
    opaqueBytes: new Uint8Array(W * H * 4),
    anim: undefined,
  };
}

const info = (CK, alphaType) => ({
  width: W,
  height: H,
  colorType: CK.ColorType.RGBA_8888,
  alphaType,
  colorSpace: CK.ColorSpace.SRGB,
});

// The background pass ignores the mask. Skia copies alpha even for an "opaque" image, and a
// colour-filter fix costs ~70 ms in WASM, so set alpha to 255 in JS (~3 ms) and copy.
function drawFrame(s, bytes, opaque) {
  const { CK } = s;
  let pixels = bytes;
  if (opaque) {
    s.opaqueBytes.set(bytes);
    for (let i = 3; i < s.opaqueBytes.length; i += 4) s.opaqueBytes[i] = 255;
    pixels = s.opaqueBytes;
  }
  const type = opaque ? CK.AlphaType.Opaque : CK.AlphaType.Unpremul;
  const img = CK.MakeImage(info(CK, type), pixels, W * 4);
  s.canvas.drawImage(img, 0, 0, null);
  img.delete();
}

function paragraph(s, words, { highlight = -1, size = 80 } = {}) {
  const { CK } = s;
  const style = new CK.ParagraphStyle({
    textStyle: { color: CK.WHITE, fontFamilies: FAMILIES, fontSize: size },
    textAlign: CK.TextAlign.Center,
  });
  const builder = CK.ParagraphBuilder.MakeFromFontProvider(style, s.provider);
  words.forEach((word, i) => {
    const color = i === highlight ? CK.Color(255, 214, 0, 1) : CK.WHITE;
    builder.pushStyle(new CK.TextStyle({ color, fontFamilies: FAMILIES, fontSize: size }));
    builder.addText(i === 0 ? word : ` ${word}`);
    builder.pop();
  });
  const para = builder.build();
  builder.delete();
  return para;
}

function frameMethods(s) {
  const { CK, canvas } = s;
  return {
    name: 'canvaskit',
    loadLottie(json) {
      s.anim?.delete();
      s.anim = CK.MakeManagedAnimation(json, s.lottieAssets);
      return s.anim.getMarkers().map((m) => m.name);
    },
    clear: (rgb) => canvas.clear(CK.Color(rgb[0], rgb[1], rgb[2], 1)),
    clearTransparent: () => canvas.clear(CK.TRANSPARENT),
    background: (bytes) => drawFrame(s, bytes, true),
    speaker: (bytes) => drawFrame(s, bytes, false),
    rect(rgb, r) {
      const paint = new CK.Paint();
      paint.setColor(CK.Color(rgb[0], rgb[1], rgb[2], 1));
      canvas.drawRect(CK.XYWHRect(r[0], r[1], r[2], r[3]), paint);
      paint.delete();
    },
    lottie(frame) {
      s.anim.seekFrame(frame);
      // Without an explicit destination rect Skottie draws into the wrong place.
      s.anim.render(canvas, CK.XYWHRect(0, 0, W, H));
    },
  };
}

function textMethods(s) {
  return {
    captions(highlight) {
      const para = paragraph(s, CAPTION_WORDS, { highlight });
      para.layout(820);
      s.canvas.drawParagraph(para, 130, 1240);
      para.delete();
    },
    textLine(text, y, size) {
      const para = paragraph(s, [text], { size });
      para.layout(W - 40);
      s.canvas.drawParagraph(para, 20, y);
      const glyphs = para
        .getShapedLines()
        .flatMap((l) => l.runs)
        .reduce((n, r) => n + r.glyphs.length, 0);
      para.delete();
      return glyphs;
    },
  };
}

function readMethods(s) {
  const { CK, canvas, out } = s;
  return {
    read() {
      canvas.readPixels(0, 0, info(CK, CK.AlphaType.Unpremul), out, W * 4);
      return out.toTypedArray();
    },
    readRegion([x, y, w, h]) {
      const regionInfo = { ...info(CK, CK.AlphaType.Unpremul), width: w, height: h };
      canvas.readPixels(x, y, regionInfo, out, w * 4);
      return out.toTypedArray().subarray(0, w * h * 4);
    },
    png() {
      const img = s.surface.makeImageSnapshot();
      const bytes = img.encodeToBytes();
      img.delete();
      return bytes;
    },
    wasmBytes: () => CK.HEAPU8.length,
  };
}

export async function createEngine() {
  const s = await init();
  return { ...frameMethods(s), ...textMethods(s), ...readMethods(s) };
}
