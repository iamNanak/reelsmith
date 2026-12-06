// Spike D3 (throwaway). Shared inputs: synthetic source frames, caption words, stats.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const here = new URL('.', import.meta.url).pathname;
export const fontPath = (name) => `${here}fonts/${name}`;
export const fontBytes = (name) => readFileSync(fontPath(name));

/** Synthetic "speaker" frame: gradient footage, alpha = soft ellipse person mask. */
export function makeSourceFrame(k) {
  const data = new Uint8Array(W * H * 4);
  const cy = 1000 + k * 20;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      data[o] = (x * 255) / W;
      data[o + 1] = (y * 255) / H;
      data[o + 2] = (k * 60) % 256;
      const d = Math.hypot((x - 540) / 300, (y - cy) / 500);
      const edge = Math.min(1, Math.max(0, (1.05 - d) / 0.1));
      data[o + 3] = Math.round(edge * 255);
    }
  }
  return data;
}

export const CAPTION_WORDS = [
  'Nobody',
  'tells',
  'you',
  'this',
  'बहुत',
  'about',
  'running',
  'a',
  'store',
  '🔥',
];

/** Index of the highlighted caption word at frame i (one word per 300 ms). */
export const highlightAt = (i) => Math.floor((i * 1000) / FPS / 300) % CAPTION_WORDS.length;

/** Lottie frame (fractional) for output frame i at 29.97 fps output; the 30 fps cue repeats. */
export const lottieFrameAt = (i) => ((i * 30 * 1001) / 30000) % 30;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return { mean: +mean.toFixed(2), p95: +p95.toFixed(2), max: +sorted.at(-1).toFixed(2) };
}

export const DEVANAGARI = 'किसी क्षत्रिय र्क';
export const T2_LINES = [
  DEVANAGARI,
  'नमस्ते 🙏🏽 दोस्तों 🔥',
  'Hinglish: yeh store बहुत अच्छा है 👍🏾',
  'Emoji ZWJ: 👨‍👩‍👧 🏳️‍🌈 ❤️‍🔥',
];
