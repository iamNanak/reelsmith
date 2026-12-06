import { describe, expect, it } from 'vitest';
import { binaryCandidates } from './binary-candidates.js';

describe('binaryCandidates', () => {
  it('lists PATH entries first, then the Homebrew folders', () => {
    expect(binaryCandidates('ffmpeg', '/usr/bin:/bin')).toEqual([
      '/usr/bin/ffmpeg',
      '/bin/ffmpeg',
      '/opt/homebrew/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
    ]);
  });

  it('skips empty and relative PATH entries and duplicates', () => {
    expect(binaryCandidates('ffmpeg', ':.:node_modules/.bin:/opt/homebrew/bin/:/usr/bin')).toEqual([
      '/opt/homebrew/bin/ffmpeg',
      '/usr/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
    ]);
  });

  it('uses only the Homebrew folders when PATH is missing', () => {
    expect(binaryCandidates('ffmpeg', undefined)).toEqual([
      '/opt/homebrew/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
    ]);
  });

  it('returns an absolute path unchanged and nothing for other names with a slash', () => {
    expect(binaryCandidates('/usr/bin/true', '/bin')).toEqual(['/usr/bin/true']);
    expect(binaryCandidates('bin/ffmpeg', '/bin')).toEqual([]);
    expect(binaryCandidates('', '/bin')).toEqual([]);
  });
});
