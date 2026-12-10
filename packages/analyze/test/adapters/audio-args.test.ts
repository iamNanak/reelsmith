import { describe, expect, it } from 'vitest';
import { audioArgs } from '../../src/adapters/ffmpeg.adapter.js';

describe('audioArgs', () => {
  it('extracts the whole track without a range', () => {
    const args = audioArgs({ input: '/in.mp4', output: '/a.wav' });
    expect(args).not.toContain('-ss');
    expect(args.slice(-7)).toEqual(['-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '/a.wav']);
  });

  it('seeks on the input and takes only the chunk', () => {
    const args = audioArgs({
      input: '/in.mp4',
      output: '/c.wav',
      range: { startMs: 598_000, endMs: 1_198_000 },
    });
    const at = args.indexOf('-ss');
    expect(args.slice(at, at + 4)).toEqual(['-ss', '598.000', '-t', '600.000']);
    expect(at).toBeLessThan(args.indexOf('-i'));
  });
});
