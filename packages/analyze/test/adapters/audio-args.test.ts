import { describe, expect, it } from 'vitest';
import { audioArgs } from '../../src/adapters/ffmpeg.adapter.js';
import { whisperArgs } from '../../src/adapters/whisper.adapter.js';

describe('audioArgs', () => {
  it('extracts the whole track without a range', () => {
    const args = audioArgs({ input: '/in.mp4', output: '/a.wav' });
    expect(args).not.toContain('-ss');
    expect(args).not.toContain('-af');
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
    expect(args.join(' ')).toContain('-af aresample=async=1:first_pts=0');
  });
});

describe('whisperArgs', () => {
  const req = { wavPath: '/c.wav', modelPath: '/m.bin', language: 'en' };

  it('passes no context limit unless asked', () => {
    expect(whisperArgs(req, '/c.wav.whisper')).not.toContain('-mc');
  });

  it('turns off carried context for a long source chunk', () => {
    const args = whisperArgs({ ...req, maxContext: 0 }, '/c.wav.whisper');
    expect(args.slice(args.indexOf('-mc'), args.indexOf('-mc') + 2)).toEqual(['-mc', '0']);
  });
});
