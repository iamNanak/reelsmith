// Synthetic signals for the pure domain tests: scene scores, grey frames and PCM.
import type { SceneScore } from '../src/domain/cut-detect.js';
import type { Pcm } from '../src/domain/tempo.js';
import type { GrayFrame } from '../src/domain/text-bands.js';

/** Small seeded PRNG (mulberry32), so every run sees the same "noise". */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Low noisy scene scores at `fps`, with the given frames overridden. */
export function sceneScores(options: {
  seconds: number;
  fps: number;
  spikes?: Readonly<Record<number, number>>;
  noise?: number;
}): SceneScore[] {
  const random = seeded(7);
  const frames = Math.round(options.seconds * options.fps);
  return Array.from({ length: frames }, (_, frame) => ({
    atMs: Math.round((frame * 1000) / options.fps),
    score: options.spikes?.[frame] ?? random() * (options.noise ?? 0.02),
  }));
}

export interface CaptionDraw {
  /** Vertical centre of the text block, 0–1. */
  readonly yFraction: number;
  readonly lines?: number;
  /** Glyph height as a fraction of the frame height. */
  readonly lineFraction?: number;
}

/** A soft, slightly noisy gradient, like an out-of-focus room behind a speaker. */
export function backgroundFrame(width: number, height: number, seed = 3): GrayFrame {
  const random = seeded(seed);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels[y * width + x] = Math.round(
        70 + (60 * y) / height + 20 * Math.sin(x / 17) + random() * 8,
      );
    }
  }
  return { width, height, pixels };
}

function drawGlyphRow(frame: GrayFrame, top: number, rows: number): void {
  const from = Math.round(frame.width * 0.15);
  const to = Math.round(frame.width * 0.85);
  for (let y = top; y < top + rows; y += 1) {
    for (let x = from; x < to; x += 1) {
      // 2 px white stroke, 1 px black outline each side, 1 px gap: 5 px per "letter stroke".
      const phase = (x - from) % 5;
      const value = phase === 1 || phase === 2 ? 245 : 15;
      if (phase !== 4) frame.pixels[y * frame.width + x] = value;
    }
  }
}

/** Draws white-on-black-outline "text" lines centred on yFraction. */
export function drawCaption(frame: GrayFrame, caption: CaptionDraw): GrayFrame {
  const lines = caption.lines ?? 1;
  const rows = Math.max(3, Math.round(frame.height * (caption.lineFraction ?? 0.035)));
  const spacing = Math.round(rows * 0.4);
  const block = lines * rows + (lines - 1) * spacing;
  const top = Math.round(caption.yFraction * frame.height - block / 2);
  for (let line = 0; line < lines; line += 1) {
    drawGlyphRow(frame, top + line * (rows + spacing), rows);
  }
  return frame;
}

/** A decaying 1 kHz tick on every beat, over quiet noise. */
export function clickTrack(options: {
  bpm: number;
  seconds: number;
  sampleRate: number;
  /** When the first click sounds (default 0). */
  offsetMs?: number;
}): Pcm {
  const random = seeded(11);
  const total = Math.round(options.seconds * options.sampleRate);
  const period = 60 / options.bpm;
  const offset = (options.offsetMs ?? 0) / 1000;
  const samples = new Float32Array(total);
  for (let index = 0; index < total; index += 1) {
    const t = index / options.sampleRate;
    const sinceBeat = t < offset ? Infinity : (t - offset) % period;
    const tick = 0.7 * Math.sin(2 * Math.PI * 1000 * t) * Math.exp(-40 * sinceBeat);
    samples[index] = tick + (random() - 0.5) * 0.01;
  }
  return { samples, sampleRate: options.sampleRate };
}

/** Short bursts at random times (about `perSecond` of them): rhythm without a beat, like speech. */
export function randomBursts(options: {
  perSecond: number;
  seconds: number;
  sampleRate: number;
}): Pcm {
  const random = seeded(5);
  const total = Math.round(options.seconds * options.sampleRate);
  const samples = new Float32Array(total);
  let next = 0;
  while (next < total) {
    const length = Math.round(options.sampleRate * (0.08 + random() * 0.15));
    for (let index = next; index < Math.min(total, next + length); index += 1) {
      samples[index] = 0.4 * Math.sin((2 * Math.PI * 220 * index) / options.sampleRate);
    }
    next += Math.round((options.sampleRate * -Math.log(1 - random())) / options.perSecond) + length;
  }
  return { samples, sampleRate: options.sampleRate };
}
