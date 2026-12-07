/**
 * Numbers for comparing two person maskers on the same clip (ONNX against Apple Vision), in the
 * terms of spike D1 (0005): a pixel is "person" at 128 or above; frame-to-frame IoU on still
 * pairs (the video itself barely changed) measures flicker.
 */

const PERSON = 128;
/** D1: a pair is "still" when the mean pixel change of a 90x160 grey copy is under 1.5. */
const STILL_MEAN_DIFF = 1.5;

/** Intersection over union of the person areas of two same-size gray masks (1 when both empty). */
export function maskIou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i += 1) {
    const inA = (a[i] ?? 0) >= PERSON;
    const inB = (b[i] ?? 0) >= PERSON;
    if (inA && inB) inter += 1;
    if (inA || inB) union += 1;
  }
  return union === 0 ? 1 : inter / union;
}

/** Mean absolute difference of two same-size gray frames, 0–255. */
export function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return a.length === 0 ? 0 : total / a.length;
}

export interface Summary {
  readonly count: number;
  readonly mean: number;
  /** 5th percentile: one value in twenty is at or below it. */
  readonly p5: number;
  readonly min: number;
}

export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) return { count: 0, mean: Number.NaN, p5: Number.NaN, min: Number.NaN };
  const sorted = [...values].sort((x, y) => x - y);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const p5 = sorted[Math.floor(0.05 * (sorted.length - 1))] ?? Number.NaN;
  return { count: sorted.length, mean, p5, min: sorted[0] ?? Number.NaN };
}

/** One frame of each mask plus a small grey copy of the source, all for the same grid frame. */
interface ParityFrame {
  readonly reference: Uint8Array;
  readonly candidate: Uint8Array;
  readonly source: Uint8Array;
}

export interface ParityReport {
  /** IoU of candidate against reference, per frame. */
  readonly agreement: Summary;
  /** Frame-to-frame IoU on still pairs, per masker (D1's flicker measure). */
  readonly referenceStill: Summary;
  readonly candidateStill: Summary;
  /** Mean absolute frame-to-frame change of each mask over all pairs, 0–255. */
  readonly referenceFlicker: number;
  readonly candidateFlicker: number;
}

export interface ParityAccumulator {
  add(frame: ParityFrame): void;
  report(): ParityReport;
}

/** Collects parity numbers frame by frame, so whole clips never sit in memory. */
export function createParityAccumulator(): ParityAccumulator {
  const agreement: number[] = [];
  const still = { reference: [] as number[], candidate: [] as number[] };
  const change = { reference: [] as number[], candidate: [] as number[] };
  let previous: ParityFrame | undefined;
  return {
    add(frame) {
      agreement.push(maskIou(frame.reference, frame.candidate));
      if (previous !== undefined) {
        const isStill = meanAbsDiff(previous.source, frame.source) < STILL_MEAN_DIFF;
        for (const key of ['reference', 'candidate'] as const) {
          change[key].push(meanAbsDiff(previous[key], frame[key]));
          if (isStill) still[key].push(maskIou(previous[key], frame[key]));
        }
      }
      previous = frame;
    },
    report: () => ({
      agreement: summarize(agreement),
      referenceStill: summarize(still.reference),
      candidateStill: summarize(still.candidate),
      referenceFlicker: summarize(change.reference).mean,
      candidateFlicker: summarize(change.candidate).mean,
    }),
  };
}
