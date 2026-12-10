import { describe, expect, it } from 'vitest';
import { createLoudnessMeter, LOUDNESS_FLOOR_DB, loudnessArgs } from './loudness.js';

function tone(amplitude: number, samples: number): Int16Array {
  return Int16Array.from({ length: samples }, (_, i) => (i % 2 === 0 ? amplitude : -amplitude));
}

describe('createLoudnessMeter', () => {
  it('gives one dBFS value per step: full scale at 0 dB, half scale at -6 dB', () => {
    const meter = createLoudnessMeter({ sampleRate: 1000, stepMs: 50 });
    meter.push(tone(32767, 50));
    meter.push(tone(16384, 50));
    expect(meter.finish()).toEqual([0, -6]);
  });

  it('joins samples split across pushes and drops a partial last step', () => {
    const meter = createLoudnessMeter({ sampleRate: 1000, stepMs: 50 });
    meter.push(tone(1000, 30));
    meter.push(tone(1000, 45));
    expect(meter.finish()).toHaveLength(1);
  });

  it('floors digital silence instead of returning -Infinity', () => {
    const meter = createLoudnessMeter({ sampleRate: 1000, stepMs: 50 });
    meter.push(new Int16Array(50));
    expect(meter.finish()).toEqual([LOUDNESS_FLOOR_DB]);
  });
});

describe('loudnessArgs', () => {
  it('decodes the first audio stream to 8 kHz mono PCM on stdout, gaps filled', () => {
    const args = loudnessArgs('/clips/talk.mp4');
    expect(args).toContain('aresample=async=1:first_pts=0');
    expect(args.slice(-7)).toEqual(['-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1']);
    expect(args.slice(args.indexOf('-i'), args.indexOf('-i') + 4)).toEqual([
      '-i',
      '/clips/talk.mp4',
      '-map',
      '0:a:0',
    ]);
  });
});
