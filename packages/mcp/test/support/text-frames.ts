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
export function drawText(frame: GrayFrame, at: { yFraction: number; words: number }): GrayFrame {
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
      if (value !== undefined) frame.pixels[y * W + from + i] = value;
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
