// Spike D3 (throwaway). @napi-rs/canvas (native Skia, CPU raster) engine for the shared runner.
import { createRequire } from 'node:module';
import { CAPTION_WORDS, H, W, fontPath } from './common.js';

const require = createRequire(import.meta.url);

const FONTS = {
  'RS Sans': 'NotoSans-Bold.ttf',
  'RS Devanagari': 'NotoSansDevanagari-Bold.ttf',
  'RS Emoji': 'NotoColorEmoji.ttf',
  // Also under the Lottie font names; napi's Lottie player ignores them anyway (see 0002).
  'NotoSans-Bold': 'NotoSans-Bold.ttf',
  'NotoSansDevanagari-Bold': 'NotoSansDevanagari-Bold.ttf',
};
const FONT = (size) => `${size}px "RS Sans", "RS Devanagari", "RS Emoji"`;

function init() {
  const napi = require('@napi-rs/canvas');
  for (const [family, file] of Object.entries(FONTS)) {
    napi.GlobalFonts.registerFromPath(fontPath(file), family);
  }
  const cv = napi.createCanvas(W, H);
  const scratch = napi.createCanvas(W, H);
  return {
    napi,
    cv,
    ctx: cv.getContext('2d'),
    scratch,
    sctx: scratch.getContext('2d'),
    opaque: new Uint8ClampedArray(W * H * 4),
    layers: new Map(),
    anim: undefined,
  };
}

const clamped = (bytes) => new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function pixelMethods(s) {
  const { napi, ctx } = s;
  return {
    background(bytes) {
      // putImageData stores premultiplied pixels, so force alpha 255 first or colour is lost.
      s.opaque.set(bytes);
      for (let i = 3; i < s.opaque.length; i += 4) s.opaque[i] = 255;
      ctx.putImageData(new napi.ImageData(s.opaque, W, H), 0, 0);
    },
    speaker(bytes) {
      s.sctx.putImageData(new napi.ImageData(clamped(bytes), W, H), 0, 0);
      ctx.drawImage(s.scratch, 0, 0);
    },
    /** Blend an unpremultiplied RGBA region onto the frame; keep it under `key` for reuse. */
    layer(bytes, [x, y, w, h], key) {
      let cached = s.layers.get(key);
      if (cached === undefined || bytes !== null) {
        cached ??= napi.createCanvas(W, H);
        cached.getContext('2d').putImageData(new napi.ImageData(clamped(bytes), w, h), x, y);
        s.layers.set(key, cached);
      }
      ctx.drawImage(cached, x, y, w, h, x, y, w, h);
    },
    read: () => ctx.getImageData(0, 0, W, H).data,
    png: () => s.cv.toBuffer('image/png'),
    wasmBytes: () => 0,
  };
}

function drawMethods(s) {
  const { ctx } = s;
  return {
    name: 'napi',
    loadLottie(json) {
      s.anim = s.napi.LottieAnimation.loadFromData(json);
      return JSON.parse(json).markers.map((m) => m.cm);
    },
    clear: (rgb) => drawRect(ctx, rgb, [0, 0, W, H]),
    rect: (rgb, r) => drawRect(ctx, rgb, r),
    lottie(frame) {
      s.anim.seekFrame(frame);
      s.anim.render(ctx);
    },
    captions: (highlight) => drawCaptions(ctx, highlight),
    textLine(text, y, size) {
      ctx.font = FONT(size);
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'white';
      ctx.fillText(text, 20, y);
      return null;
    },
  };
}

function drawRect(ctx, rgb, r) {
  ctx.fillStyle = `rgb(${rgb.join(',')})`;
  ctx.fillRect(r[0], r[1], r[2], r[3]);
}

function drawCaptions(ctx, highlight) {
  ctx.font = FONT(80);
  ctx.textBaseline = 'top';
  const widths = CAPTION_WORDS.map((w) => ctx.measureText(`${w} `).width);
  let x = 130;
  let y = 1240;
  CAPTION_WORDS.forEach((word, i) => {
    if (x + widths[i] > 950) {
      x = 130;
      y += 110;
    }
    ctx.fillStyle = i === highlight ? 'rgb(255,214,0)' : 'white';
    ctx.fillText(word, x, y);
    x += widths[i];
  });
}

export function createEngine() {
  const s = init();
  return Promise.resolve({ ...drawMethods(s), ...pixelMethods(s) });
}
