import { describe, expect, it } from 'vitest';
import { decodeF32le, parseReelFacts, parseSceneScores, splitGrayFrames } from './media-output.js';

describe('parseReelFacts', () => {
  it('reads duration and which streams exist', () => {
    const json = {
      streams: [{ codec_type: 'video' }, { codec_type: 'audio' }],
      format: { duration: '12.345' },
    };
    expect(parseReelFacts(json)).toEqual({
      ok: true,
      value: { durationMs: 12_345, hasVideo: true, hasAudio: true },
    });
  });

  it('does not count cover art as video', () => {
    const json = {
      streams: [{ codec_type: 'audio' }, { codec_type: 'video', disposition: { attached_pic: 1 } }],
      format: { duration: '3' },
    };
    const facts = parseReelFacts(json);
    expect(facts.ok && facts.value.hasVideo).toBe(false);
  });

  it('falls back to the video stream duration', () => {
    const facts = parseReelFacts({ streams: [{ codec_type: 'video', duration: '2.5' }] });
    expect(facts.ok && facts.value.durationMs).toBe(2500);
  });

  it('rejects output without a duration or that is not an object', () => {
    expect(!parseReelFacts({ streams: [] }).ok && 'failed').toBe('failed');
    const notObject = parseReelFacts('nope');
    expect(!notObject.ok && notObject.error.code).toBe('INPUT_CORRUPT');
  });
});

describe('parseSceneScores', () => {
  it('pairs each frame time with its score', () => {
    const text = [
      'frame:0    pts:0       pts_time:0',
      'lavfi.scene_score=0.000000',
      'frame:1    pts:512     pts_time:0.0333333',
      'lavfi.scene_score=0.560899',
      'frame:2    pts:1024    pts_time:0.0666667',
    ].join('\n');
    expect(parseSceneScores(text)).toEqual([
      { atMs: 0, score: 0 },
      { atMs: 33, score: 0.560899 },
    ]);
  });

  it('is empty for empty output', () => {
    expect(parseSceneScores('')).toEqual([]);
  });
});

describe('raw bytes', () => {
  it('splits grey frames and drops a partial one', () => {
    const frames = splitGrayFrames(new Uint8Array(2 * 3 * 2 + 4), 2, 3);
    expect(frames).toHaveLength(2);
    expect(frames[0]?.pixels).toHaveLength(6);
  });

  it('decodes little-endian float PCM, even from an unaligned view', () => {
    const source = new Float32Array([0.5, -0.25, 1]);
    const padded = new Uint8Array(13);
    padded.set(new Uint8Array(source.buffer), 1);
    expect([...decodeF32le(padded.subarray(1))]).toEqual([0.5, -0.25, 1]);
  });
});
