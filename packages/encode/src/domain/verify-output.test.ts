import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts } from './probe-facts.js';
import { verifyOutput } from './verify-output.js';

const ntsc = { num: 30000, den: 1001 };

const good: ProbeFacts = {
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  durationMs: 4004,
  video: {
    codec: 'h264',
    width: 1080,
    height: 1920,
    displayWidth: 1080,
    displayHeight: 1920,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
    colorTransfer: 'bt709',
    avgFrameRate: ntsc,
    rFrameRate: ntsc,
    frameCount: 120,
    durationMs: 4004,
  },
  audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationMs: 4004 },
};

const expected = { frameRate: ntsc, frameCount: 120, size: canvasSize('9:16') };

function problems(facts: ProbeFacts, exp = expected): string {
  const result = verifyOutput(facts, exp);
  return result.ok ? '' : result.error.message;
}

describe('verifyOutput', () => {
  it('accepts a correct reel and reports its facts', () => {
    expect(verifyOutput(good, expected)).toEqual({
      ok: true,
      value: { frameCount: 120, videoMs: 4004, audioMs: 4004 },
    });
  });

  it('rejects a missing video stream with OUTPUT_INVALID', () => {
    const noVideo: ProbeFacts = { formatName: good.formatName, durationMs: good.durationMs };
    const result = verifyOutput(noVideo, expected);
    expect(result.ok ? undefined : result.error.code).toBe('OUTPUT_INVALID');
  });

  it('rejects wrong codec, size or pixel format', () => {
    const video = good.video ?? expect.fail();
    expect(problems({ ...good, video: { ...video, codec: 'hevc' } })).toContain('codec');
    expect(problems({ ...good, video: { ...video, width: 1920, height: 1080 } })).toContain(
      '1080×1920',
    );
    expect(problems({ ...good, video: { ...video, pixFmt: 'yuv444p' } })).toContain('yuv420p');
  });

  it('rejects a frame count off by more than 1', () => {
    const video = good.video ?? expect.fail();
    expect(problems({ ...good, video: { ...video, frameCount: 118 } })).toContain('frames');
    expect(problems({ ...good, video: { ...video, frameCount: 121 } })).toBe('');
  });

  it('rejects audio and video that differ by more than one frame', () => {
    const audio = good.audio ?? expect.fail();
    expect(problems({ ...good, audio: { ...audio, durationMs: 4100 } })).toContain('audio');
    expect(problems({ ...good, audio: { ...audio, durationMs: 4030 } })).toBe('');
  });

  it('requires 48 kHz stereo AAC', () => {
    const video = good.video ?? expect.fail();
    const audio = good.audio ?? expect.fail();
    expect(problems({ ...good, audio: { ...audio, codec: 'opus' } })).toContain('AAC');
    expect(problems({ ...good, audio: { ...audio, sampleRate: 44100 } })).toContain('48');
    const silent: ProbeFacts = { formatName: good.formatName, durationMs: 4004, video };
    expect(problems(silent)).toContain('audio');
  });

  it('lists every problem at once', () => {
    const video = good.video ?? expect.fail();
    const message = problems({ ...good, video: { ...video, codec: 'hevc', pixFmt: 'nv12' } });
    expect(message).toContain('codec');
    expect(message).toContain('yuv420p');
  });

  it.each(CanvasSchema.options)('accepts a %s reel at its canvas size only', (canvas) => {
    const size = canvasSize(canvas);
    if (good.video === undefined) throw new Error('fixture');
    const video = { ...good.video, width: size.width, height: size.height };
    const exp = { ...expected, size };
    expect(verifyOutput({ ...good, video }, exp).ok).toBe(true);
    const nineSixteen = verifyOutput(good, exp);
    expect(nineSixteen.ok).toBe(canvas === '9:16');
    if (canvas !== '9:16') {
      expect(problems(good, exp)).toContain(
        `video is 1080×1920, expected ${String(size.width)}×${String(size.height)}`,
      );
    }
  });
});
