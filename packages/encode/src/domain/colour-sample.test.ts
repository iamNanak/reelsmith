import { describe, expect, it } from 'vitest';
import { colourSampleArgs, MAX_SAMPLES } from './colour-sample.js';

describe('colourSampleArgs', () => {
  const sdr = { matrix: 'bt709', transfer: 'sdr', bitDepth: 8, height: 1080 } as const;

  it('reads key frames only, small packed RGB, a bounded count', () => {
    const args = colourSampleArgs('/clips/a.mp4', sdr);
    expect(args.slice(args.indexOf('-skip_frame'), args.indexOf('-skip_frame') + 2)).toEqual([
      '-skip_frame',
      'nokey',
    ]);
    expect(args[args.indexOf('-frames:v') + 1]).toBe(String(MAX_SAMPLES));
    expect(args[args.indexOf('-filter_complex') + 1]).toBe(
      '[0:v:0]scale=w=64:h=64:flags=area:in_color_matrix=bt709,format=rgb24[sample]',
    );
    expect(args.at(-1)).toBe('pipe:1');
  });

  it('brings other matrices to BT.709 first, like the render chain', () => {
    const args = colourSampleArgs('/clips/a.mp4', { ...sdr, matrix: 'smpte170m' });
    expect(args[args.indexOf('-filter_complex') + 1]).not.toMatch(/^\[0:v:0\]scale=w=64/);
  });
});
