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

  describe('on Windows', () => {
    const PATH = 'C:\\Windows\\system32;"C:\\Program Files\\ffmpeg\\bin";relative;;D:\\tools\\';

    it('splits PATH on semicolons, unquotes folders and adds .exe', () => {
      expect(binaryCandidates('ffmpeg', PATH, 'win32')).toEqual([
        'C:\\Windows\\system32\\ffmpeg.exe',
        'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
        'D:\\tools\\ffmpeg.exe',
      ]);
    });

    it('keeps an extension that is already there and skips the Homebrew folders', () => {
      expect(binaryCandidates('ffmpeg.exe', 'C:\\bin', 'win32')).toEqual(['C:\\bin\\ffmpeg.exe']);
      expect(binaryCandidates('ffmpeg', undefined, 'win32')).toEqual([]);
    });

    it('returns drive and UNC paths unchanged and nothing for relative paths', () => {
      const drive = 'C:\\ffmpeg\\bin\\ffmpeg.exe';
      const unc = '\\\\server\\share\\ffmpeg.exe';
      expect(binaryCandidates(drive, '', 'win32')).toEqual([drive]);
      expect(binaryCandidates('C:/ffmpeg/ffmpeg.exe', '', 'win32')).toEqual([
        'C:/ffmpeg/ffmpeg.exe',
      ]);
      expect(binaryCandidates(unc, '', 'win32')).toEqual([unc]);
      expect(binaryCandidates('bin\\ffmpeg', 'C:\\x', 'win32')).toEqual([]);
    });

    it('keeps a drive root as it is', () => {
      expect(binaryCandidates('ffmpeg', 'C:\\', 'win32')).toEqual(['C:\\ffmpeg.exe']);
    });
  });
});
