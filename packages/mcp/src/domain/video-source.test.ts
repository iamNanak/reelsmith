import { describe, expect, it } from 'vitest';
import type { VideoInfo } from './video-probe.js';
import { creditLine, diskNeeded, downloadKey, sourceFileName } from './video-source.js';

const GIB = 1024 ** 3;
const info: VideoInfo = {
  videoId: 'dY7Gt90_O98',
  title: 'A talk',
  channel: 'Some channel',
  durationSec: 300,
  liveStatus: 'not_live',
  availability: 'public',
  ageLimit: 0,
};

describe('sourceFileName and downloadKey', () => {
  it('names the whole video and a part', () => {
    expect(sourceFileName('abc', undefined)).toBe('abc.mp4');
    expect(sourceFileName('abc', { fromSec: 60, toSec: 80.25 })).toBe('abc 60-80.3.mp4');
    expect(downloadKey('abc')).toBe('download:abc:all');
    expect(downloadKey('abc', { fromSec: 60, toSec: 80 })).toBe('download:abc:60-80');
  });
});

describe('diskNeeded', () => {
  it('is the estimate times 1.5 plus 1 GiB, or 3 GiB when unknown', () => {
    expect(diskNeeded(GIB)).toBe(2.5 * GIB);
    expect(diskNeeded()).toBe(3 * GIB);
  });
});

describe('creditLine', () => {
  it('credits Creative Commons videos only', () => {
    expect(
      creditLine({ ...info, licence: 'Creative Commons Attribution license (reuse allowed)' }),
    ).toBe('credit: A talk by Some channel, https://www.youtube.com/watch?v=dY7Gt90_O98 (CC BY)');
    expect(creditLine({ ...info, licence: 'Standard YouTube License' })).toBeUndefined();
    expect(creditLine(info)).toBeUndefined();
  });
});
