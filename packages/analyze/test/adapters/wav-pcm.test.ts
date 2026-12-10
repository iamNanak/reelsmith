import { describe, expect, it } from 'vitest';
import { parseWav, wavBytes } from '../../src/adapters/wav-pcm.adapter.js';

describe('wav files', () => {
  it('reads back what it writes', () => {
    const samples = Int16Array.from([0, 1, -1, 32767, -32768]);
    const read = parseWav(wavBytes({ sampleRate: 16_000, samples }));
    expect(read.ok && read.value.sampleRate).toBe(16_000);
    expect(read.ok && [...read.value.samples]).toEqual([...samples]);
  });

  it('skips a LIST chunk before the data, as ffmpeg writes it', () => {
    const plain = wavBytes({ sampleRate: 8000, samples: Int16Array.from([5, 6]) });
    const list = new Uint8Array([...new TextEncoder().encode('LIST'), 2, 0, 0, 0, 9, 9]);
    const withList = new Uint8Array([...plain.subarray(0, 36), ...list, ...plain.subarray(36)]);
    const read = parseWav(withList);
    expect(read.ok && [...read.value.samples]).toEqual([5, 6]);
  });

  it('rejects stereo and non-WAV input', () => {
    const stereo = wavBytes({ sampleRate: 8000, samples: Int16Array.from([1, 2]) });
    stereo[22] = 2;
    expect(parseWav(stereo).ok).toBe(false);
    expect(parseWav(new Uint8Array(50)).ok).toBe(false);
  });
});
