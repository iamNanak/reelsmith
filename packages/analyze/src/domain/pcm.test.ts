import { describe, expect, it } from 'vitest';
import { slicePcm } from './pcm.js';

describe('slicePcm', () => {
  const pcm = { sampleRate: 1000, samples: Int16Array.from({ length: 3000 }, (_, k) => k % 100) };

  it('copies the range and pads it with silence to minMs', () => {
    const slice = slicePcm(pcm, { range: { startMs: 100, endMs: 400 }, minMs: 1000 });
    expect(slice.samples).toHaveLength(1000);
    expect(slice.samples[0]).toBe(0);
    expect(slice.samples[1]).toBe(1);
    expect(slice.samples[299]).toBe(99);
    expect(slice.samples[300]).toBe(0);
    expect(slice.samples[999]).toBe(0);
  });

  it('keeps a long slice as is and clamps to the audio', () => {
    expect(
      slicePcm(pcm, { range: { startMs: 1000, endMs: 5000 }, minMs: 10 }).samples,
    ).toHaveLength(2000);
  });
});
