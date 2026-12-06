// Spike D3 (throwaway). Where does CanvasKit spend time on a full-frame RGBA upload + draw?
import console from 'node:console';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { H, W, makeSourceFrame } from './common.js';

const require = createRequire(import.meta.url);
const CK = await require('canvaskit-wasm/bin/full/canvaskit.js')();
const surface = CK.MakeSurface(W, H);
const canvas = surface.getCanvas();
const src = makeSourceFrame(0);
const info = (alphaType) => ({
  width: W,
  height: H,
  colorType: CK.ColorType.RGBA_8888,
  alphaType,
  colorSpace: CK.ColorSpace.SRGB,
});
const heap = CK.Malloc(Uint8Array, W * H * 4);

function time(label, fn, n = 20) {
  fn();
  const t = performance.now();
  for (let i = 0; i < n; i++) fn();
  console.log(label.padEnd(44), ((performance.now() - t) / n).toFixed(2), 'ms');
}

time('heap.set (JS → wasm memcpy)', () => heap.toTypedArray().set(src));
time('MakeImage from JS array', () =>
  CK.MakeImage(info(CK.AlphaType.Unpremul), src, W * 4).delete(),
);
time('MakeImage from Malloc', () =>
  CK.MakeImage(info(CK.AlphaType.Unpremul), heap, W * 4).delete(),
);
const unpremul = CK.MakeImage(info(CK.AlphaType.Unpremul), src, W * 4);
const premul = CK.MakeImage(info(CK.AlphaType.Premul), src, W * 4);
const opaque = CK.MakeImage(info(CK.AlphaType.Opaque), src, W * 4);
time('drawImage unpremul src-over', () => canvas.drawImage(unpremul, 0, 0, null));
time('drawImage premul src-over', () => canvas.drawImage(premul, 0, 0, null));
time('drawImage opaque', () => canvas.drawImage(opaque, 0, 0, null));
const srcPaint = new CK.Paint();
srcPaint.setBlendMode(CK.BlendMode.Src);
time('drawImage opaque blend=Src', () => canvas.drawImage(opaque, 0, 0, srcPaint));
time('writePixels opaque', () => canvas.writePixels(src, W, H, 0, 0, CK.AlphaType.Opaque));
time('writePixels unpremul', () => canvas.writePixels(src, W, H, 0, 0, CK.AlphaType.Unpremul));
const shaderPaint = new CK.Paint();
shaderPaint.setShader(
  unpremul.makeShaderOptions(
    CK.TileMode.Clamp,
    CK.TileMode.Clamp,
    CK.FilterMode.Nearest,
    CK.MipmapMode.None,
  ),
);
time('drawRect with image shader (unpremul)', () =>
  canvas.drawRect(CK.XYWHRect(0, 0, W, H), shaderPaint),
);
time('clear', () => canvas.clear(CK.BLACK));
