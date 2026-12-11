import type { TimeRange } from '@reelsmith/schema';

/** 16-bit mono audio, the format analyze extracts for whisper. */
export interface Pcm {
  readonly sampleRate: number;
  readonly samples: Int16Array;
}

export interface SliceRequest {
  readonly range: TimeRange;
  /** Silence added after the slice until it lasts this long (whisper-cli skips audio under 1 s). */
  readonly minMs: number;
}

/** A copy of the range, padded with trailing silence to `minMs`. */
export function slicePcm(pcm: Pcm, { range, minMs }: SliceRequest): Pcm {
  const at = (ms: number) =>
    Math.max(0, Math.min(pcm.samples.length, Math.round((ms * pcm.sampleRate) / 1000)));
  const from = at(range.startMs);
  const to = at(range.endMs);
  const length = Math.max(to - from, Math.round((minMs * pcm.sampleRate) / 1000));
  const samples = new Int16Array(length);
  samples.set(pcm.samples.subarray(from, to));
  return { sampleRate: pcm.sampleRate, samples };
}
