import { describe, expect, it } from 'vitest';
import { resultFields, resultLines } from '../../src/adapters/tools/job-result-text.js';
import type { JobResult } from '../../src/domain/job.js';

const saved = (durationMs: number): JobResult => ({
  download: {
    path: '/h/sources/youtube/abc.mp4',
    videoId: 'abc',
    title: 'A talk',
    channel: 'Chan',
    durationMs,
    lowQuality: false,
  },
});

describe('finished download text', () => {
  it('says where it is saved and points at analyze', () => {
    expect(resultLines(saved(120_000), 'download')).toEqual([
      'saved: /h/sources/youtube/abc.mp4',
      'title: A talk (Chan), 120 s',
      'next: analyze {clipPath: "/h/sources/youtube/abc.mp4"}',
    ]);
  });

  it('adds find_clips for a video over 180 s and exposes the result', () => {
    expect(resultLines(saved(600_000), 'download').at(-1)).toBe(
      'next: analyze {clipPath: "/h/sources/youtube/abc.mp4"}, then find_clips',
    );
    expect(resultFields(saved(1000))['download']).toMatchObject({ videoId: 'abc' });
  });
});
