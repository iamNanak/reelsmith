// Synthetic grey frames with caption-like text, for the burned-in caption tests.
import type { GrayFrame } from '@reelsmith/clone';

export const W = 216;
export const H = 384;

/** Small seeded PRNG (mulberry32), so every run sees the same frames. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A soft, slightly noisy gradient, like a room behind a speaker. */
export function background(seed: number): GrayFrame {
  const random = seeded(seed);
  const pixels = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      pixels[y * W + x] = Math.round(70 + (60 * y) / H + 20 * Math.sin(x / 17) + random() * 8);
    }
  }
  return { width: W, height: H, pixels };
}

/**
 * One line of white glyphs with a dark outline centred on `yFraction`. `words` picks where the
 * strokes and word gaps fall, so a different seed is different text at the same place.
 */
export function drawText(
  frame: GrayFrame,
  at: { yFraction: number; words: number; highlight?: { from: number; to: number } },
): GrayFrame {
  const random = seeded(at.words);
  const rows = Math.round(H * 0.035);
  const top = Math.round(at.yFraction * H - rows / 2);
  const from = Math.round(W * 0.15);
  const to = Math.round(W * 0.85);
  // Strokes of random width and spacing: white core, dark outline either side.
  const row: (number | undefined)[] = [];
  let x = from;
  while (x < to) {
    const core = 1 + Math.floor(random() * 3);
    const strokeAt = [15, ...Array.from({ length: core }, () => 245), 15];
    row.push(...strokeAt, ...Array.from({ length: 1 + Math.floor(random() * 6) }, () => undefined));
    x += strokeAt.length;
  }
  for (let y = top; y < top + rows; y += 1) {
    row.slice(0, to - from).forEach((value, i) => {
      if (value === undefined) return;
      const share = i / (to - from);
      const lit =
        at.highlight !== undefined && share >= at.highlight.from && share < at.highlight.to;
      // A pink highlight is mid-grey (luma about 158) in a grey frame.
      frame.pixels[y * W + from + i] = lit && value === 245 ? 158 : value;
    });
  }
  return frame;
}

/** The frame moved `dx` pixels sideways and `dx` rows down (edges repeat): a hand-held wobble. */
export function shifted(frame: GrayFrame, dx: number): GrayFrame {
  const pixels = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const from = Math.min(H - 1, Math.max(0, y - dx)) * W + Math.min(W - 1, Math.max(0, x - dx));
      pixels[y * W + x] = frame.pixels[from] ?? 0;
    }
  }
  return { width: W, height: H, pixels };
}

/** Frame `index` of a video with burned-in captions in the lower third, new words each time. */
export function burnedCaptionFrame(index: number): GrayFrame {
  return drawText(background(index + 1), { yFraction: 0.72, words: 100 + index });
}

/**
 * A high-contrast zigzag (a patterned shirt) across the whole width from `top` to the bottom;
 * `period` and `phase` change as the cloth folds and moves.
 */
export function drawZigzag(
  frame: GrayFrame,
  at: { top: number; phase: number; period: number },
): GrayFrame {
  const first = Math.round(at.top * H);
  for (let y = first; y < H; y += 1) {
    const stripe = y - first < Math.round(H * 0.06);
    for (let x = 0; x < W; x += 1) {
      const p = at.period;
      const zig = Math.abs(((x + at.phase + (y - first) * 2) % p) - p / 2) < p / 4;
      const cloth = zig ? 240 : 20;
      frame.pixels[y * W + x] = stripe ? cloth : 40;
    }
  }
  return frame;
}

/** A white whiteboard from `top` to `bottom` with lines of dark marker writing on it. */
export function drawBoard(frame: GrayFrame, at: { top: number; bottom: number }): GrayFrame {
  const [from, to] = [Math.round(at.top * H), Math.round(at.bottom * H)];
  for (let y = from; y < to; y += 1) {
    const writing = (y - from) % 14 < 6;
    for (let x = 10; x < W - 10; x += 1) {
      const ink = writing && x > 20 && x < W - 30 && (x * 7 + y) % 9 < 3;
      frame.pixels[y * W + x] = ink ? 40 : 235;
    }
  }
  return frame;
}

/** A dark blob (a person) at `left`, from `top` down `height` share of the frame. */
export function drawBlob(frame: GrayFrame, at: { left: number; top: number; height: number }) {
  const [from, to] = [Math.round(at.top * H), Math.round((at.top + at.height) * H)];
  for (let y = from; y < Math.min(H, to); y += 1) {
    for (let x = at.left; x < Math.min(W, at.left + 60); x += 1) frame.pixels[y * W + x] = 35;
  }
  return frame;
}
