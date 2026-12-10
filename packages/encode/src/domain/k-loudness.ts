/*
 * ITU-R BS.1770 loudness on one channel of 48 kHz floats: the K-weighting filter (a high-shelf
 * then a high-pass, the standard's 48 kHz coefficients) and LUFS from a mean square. A mono
 * signal upmixed to stereo −3 dB a channel sums back to this same value, so one channel of
 * the reel's mix and a mono sound file read on one scale.
 */

export const K_RATE = 48_000;

type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

const SHELF: Biquad = [
  1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585,
];
const HIGH_PASS: Biquad = [1, -2, 1, -1.99004745483398, 0.99007225036621];

function biquad(input: Float32Array, [b0, b1, b2, a1, a2]: Biquad): Float32Array {
  const out = new Float32Array(input.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < input.length; i += 1) {
    const x = input[i] ?? 0;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] = y;
  }
  return out;
}

/** The signal through the K-weighting filter; mean squares of it give loudness. */
export function kWeight(samples: Float32Array): Float32Array {
  return biquad(biquad(samples, SHELF), HIGH_PASS);
}

/** Mean square of `k` over sample indexes [from, to). */
export function meanSquare(k: Float32Array, from: number, to: number): number {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(k.length, Math.floor(to));
  let sum = 0;
  for (let i = start; i < end; i += 1) sum += (k[i] ?? 0) ** 2;
  return end > start ? sum / (end - start) : 0;
}

/** LUFS of a K-weighted mean square (one channel standing for the stereo pair). */
export const lufs = (ms: number): number => (ms > 0 ? -0.691 + 10 * Math.log10(2 * ms) : -Infinity);

const ACTIVE_WINDOW = K_RATE / 100;
/** Windows this far under the loudest are the tail or the silence, not the sound. */
const ACTIVE_RANGE_DB = 20;

/**
 * Loudness of a short sound over its active part: the 10 ms windows within 20 dB of its
 * loudest, so a 40 ms click and a 600 ms swoosh are measured on what you actually hear.
 */
export function activeLoudness(samples: Float32Array): number {
  const k = kWeight(samples);
  const windows: number[] = [];
  for (let i = 0; i + ACTIVE_WINDOW <= k.length; i += ACTIVE_WINDOW) {
    windows.push(meanSquare(k, i, i + ACTIVE_WINDOW));
  }
  const loudest = Math.max(0, ...windows);
  const floor = loudest * 10 ** (-ACTIVE_RANGE_DB / 10);
  const active = windows.filter((ms) => ms >= floor && ms > 0);
  return lufs(active.reduce((sum, ms) => sum + ms, 0) / Math.max(1, active.length));
}
