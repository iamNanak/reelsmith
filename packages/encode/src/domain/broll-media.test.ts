import { describe, expect, it } from 'vitest';
import { classifyBrollMedia } from './broll-media.js';
import type { ProbeFacts, VideoFacts } from './probe-facts.js';

const video = (extra: Partial<VideoFacts> = {}): VideoFacts => ({
  codec: 'mjpeg',
  width: 640,
  height: 360,
  displayWidth: 640,
  displayHeight: 360,
  rotation: 0,
  pixFmt: 'yuvj420p',
  bitDepth: 8,
  ...extra,
});

describe('classifyBrollMedia', () => {
  it.each(['image2', 'png_pipe', 'webp_pipe', 'bmp_pipe', 'tiff_pipe', 'png'])(
    'classifies a one-frame %s probe as an image with display size',
    (formatName) => {
      const facts: ProbeFacts = {
        formatName,
        durationMs: 40,
        video: video({ frameCount: 1, displayWidth: 360, displayHeight: 640 }),
      };
      expect(classifyBrollMedia(facts, { path: '/a.jpg' })).toEqual({
        ok: true,
        value: { kind: 'image', path: '/a.jpg', width: 360, height: 640 },
      });
    },
  );

  it('turns a picture to its EXIF upright size: 5–8 swap the stored sides, 1–4 keep them', () => {
    const facts: ProbeFacts = {
      formatName: 'image2',
      durationMs: 40,
      video: video({ frameCount: 1 }),
    };
    const sizeFor = (orientation: 1 | 3 | 6 | 8) => {
      const result = classifyBrollMedia(facts, { path: '/a.jpg', orientation });
      return result.ok ? [result.value.width, result.value.height] : [];
    };
    expect([sizeFor(1), sizeFor(3), sizeFor(6), sizeFor(8)]).toEqual([
      [640, 360],
      [640, 360],
      [360, 640],
      [360, 640],
    ]);
  });

  it('classifies a multi-frame gif as a video with its duration', () => {
    const facts: ProbeFacts = {
      formatName: 'gif',
      durationMs: 1200,
      video: video({ codec: 'gif', frameCount: 12 }),
    };
    expect(classifyBrollMedia(facts, { path: '/a.gif' })).toEqual({
      ok: true,
      value: { kind: 'video', path: '/a.gif', width: 640, height: 360, durationMs: 1200 },
    });
  });

  it('classifies an mp4 with a duration as a video, preferring the stream length', () => {
    const facts: ProbeFacts = {
      formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
      durationMs: 2100,
      video: video({ codec: 'h264', durationMs: 2000 }),
    };
    const result = classifyBrollMedia(facts, { path: '/a.mp4' });
    expect(result.ok && result.value).toMatchObject({ kind: 'video', durationMs: 2000 });
  });

  it('is BROLL_UNSUPPORTED for audio-only facts', () => {
    const facts: ProbeFacts = {
      formatName: 'wav',
      durationMs: 1000,
      audio: { codec: 'pcm_s16le', sampleRate: 44100, channels: 1 },
    };
    const result = classifyBrollMedia(facts, { path: '/a.wav' });
    expect(!result.ok && result.error.code).toBe('BROLL_UNSUPPORTED');
  });

  it('is BROLL_UNSUPPORTED for a video stream with no size', () => {
    const facts: ProbeFacts = {
      formatName: 'image2',
      durationMs: 40,
      video: video({ displayWidth: 0, displayHeight: 0 }),
    };
    const result = classifyBrollMedia(facts, { path: '/a.jpg' });
    expect(!result.ok && result.error.code).toBe('BROLL_UNSUPPORTED');
  });
});
