import { describe, expect, it } from 'vitest';
import { checkDurations, parseProbeDurations, probeDurationArgs } from './duration.js';

const probe = JSON.stringify({
  streams: [
    { index: 0, codec_type: 'video', duration: '5.000000' },
    { index: 1, codec_type: 'audio', duration: '5.021333' },
  ],
});

describe('parseProbeDurations', () => {
  it('reads each stream type and its duration in ms', () => {
    expect(parseProbeDurations(probe)).toEqual({
      ok: true,
      value: [
        { type: 'video', durationMs: 5000 },
        { type: 'audio', durationMs: 5021.333 },
      ],
    });
  });

  it('fails on non-JSON, a missing streams list, or a stream without duration', () => {
    expect(parseProbeDurations('nope').ok).toBe(false);
    expect(parseProbeDurations('{}').ok).toBe(false);
    const noDuration = parseProbeDurations('{"streams":[{"codec_type":"audio"}]}');
    expect(noDuration.ok ? '' : noDuration.error).toBe('the audio stream has no duration');
  });
});

describe('checkDurations', () => {
  it('passes when every stream is within one frame of the timeline', () => {
    const result = checkDurations({
      streams: [
        { type: 'video', durationMs: 5000 },
        { type: 'audio', durationMs: 5033 },
      ],
      expectedMs: 5000,
      fps: 30,
    });

    expect(result.status).toBe('pass');
    expect(result.metrics).toEqual({ videoDiffMs: 0, audioDiffMs: 33 });
  });

  it('fails when audio runs more than a frame long', () => {
    const result = checkDurations({
      streams: [
        { type: 'video', durationMs: 5000 },
        { type: 'audio', durationMs: 5034 },
      ],
      expectedMs: 5000,
      fps: 30,
    });

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('audio lasts 5034 ms');
  });

  it('fails when there is no video stream', () => {
    const result = checkDurations({
      streams: [{ type: 'audio', durationMs: 5000 }],
      expectedMs: 5000,
      fps: 30,
    });

    expect(result.detail).toContain('no video stream');
  });
});

describe('probeDurationArgs', () => {
  it('asks ffprobe for stream types and durations as JSON', () => {
    expect(probeDurationArgs('/r.mp4')).toEqual([
      ...['-v', 'error', '-show_entries', 'stream=codec_type,duration'],
      ...['-of', 'json', '/r.mp4'],
    ]);
  });
});
