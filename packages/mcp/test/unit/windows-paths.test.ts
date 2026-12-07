/**
 * Windows-shaped paths, checked on any OS: the path helpers decide by a path's shape, and
 * path.win32 says what Node on Windows would make of the same text.
 */
import { win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultHome, readConfig } from '../../src/domain/config.js';
import { reelFileName, reelFileNames } from '../../src/domain/naming.js';
import {
  isAbsolutePath,
  isInside,
  joinPath,
  normalizePath,
  resolveUserPath,
} from '../../src/domain/resolve-user-path.js';

const HOME = 'C:\\Users\\me';

function resolved(raw: string): string {
  const result = resolveUserPath(raw, HOME);
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${raw}`);
  return result.value;
}

describe('resolveUserPath with Windows paths', () => {
  it.each([
    'C:\\Users\\me\\Videos\\take1.mov',
    'c:\\Users\\me\\Videos\\take1.mov',
    'C:/Users/me/Videos/take1.mov',
    'D:\\Clips\\My Movie (1).mov',
    'C:\\Users\\me\\Videos\\.\\old\\..\\take1.mov',
    'C:\\Users\\me\\\\Videos\\take1.mov',
    '\\\\nas\\media\\clips\\take1.mov',
    '\\\\nas\\media\\clips\\..\\take1.mov',
  ])('treats %s as absolute and normalises it like path.win32', (raw) => {
    expect(resolved(raw)).toBe(win32.normalize(raw));
  });

  it('keeps backslashes before brackets and spaces (they are separators, not escapes)', () => {
    expect(resolved('C:\\clips\\(old)\\take 1.mov')).toBe('C:\\clips\\(old)\\take 1.mov');
    expect(resolved('C:\\clips\\ x.mov')).toBe('C:\\clips\\ x.mov');
  });

  it('strips quotes and reads file:/// URLs with a drive letter', () => {
    expect(resolved('"C:\\Users\\me\\My Movie.mov"')).toBe('C:\\Users\\me\\My Movie.mov');
    expect(resolved('file:///C:/Users/me/My%20Movie.mov')).toBe('C:\\Users\\me\\My Movie.mov');
  });

  it('expands ~ with either separator under a Windows home', () => {
    expect(resolved('~\\Videos\\take1.mov')).toBe('C:\\Users\\me\\Videos\\take1.mov');
    expect(resolved('~/Videos/take1.mov')).toBe('C:\\Users\\me\\Videos\\take1.mov');
    expect(resolved('~')).toBe(HOME);
  });

  it('still rejects relative Windows paths, with an example in the user’s own home', () => {
    for (const raw of ['Videos\\take1.mov', 'C:take1.mov', 'take1.mov']) {
      const result = resolveUserPath(raw, HOME);
      expect(result.ok ? 'ok' : result.error.code).toBe('PATH_RELATIVE');
      if (!result.ok) expect(result.error.hint).toContain('C:\\Users\\me\\Desktop\\take1.mov');
    }
  });

  it('agrees with path.win32.isAbsolute for drive and UNC paths', () => {
    for (const path of ['C:\\x', 'C:/x', '\\\\server\\share\\x', 'C:x', 'x\\y']) {
      expect(isAbsolutePath(path)).toBe(win32.isAbsolute(path));
    }
  });
});

describe('normalizePath, joinPath and isInside on Windows paths', () => {
  it('cannot climb above the drive or the share', () => {
    expect(normalizePath('C:\\..\\..\\Windows')).toBe('C:\\Windows');
    expect(normalizePath('\\\\nas\\media\\..\\..\\x')).toBe('\\\\nas\\media\\x');
  });

  it('joins with backslashes, like path.win32.join', () => {
    expect(joinPath(HOME, 'Videos', 'Reelsmith')).toBe(win32.join(HOME, 'Videos', 'Reelsmith'));
    expect(joinPath('C:\\', 'x')).toBe('C:\\x');
  });

  it('checks containment by whole folder names, ignoring case and separator style', () => {
    const root = 'C:\\Users\\me\\Videos\\Reelsmith';
    expect(isInside('C:\\Users\\me\\Videos\\Reelsmith\\take1.mp4', root)).toBe(true);
    expect(isInside('c:\\users\\ME\\videos\\reelsmith\\take1.mp4', root)).toBe(true);
    expect(isInside('C:/Users/me/Videos/Reelsmith/take1.mp4', root)).toBe(true);
    expect(isInside('C:\\Users\\me\\Videos\\Reelsmith2\\take1.mp4', root)).toBe(false);
    expect(isInside(root, `${root}\\`)).toBe(true);
    expect(isInside('C:\\x.mp4', 'C:\\')).toBe(true);
  });
});

describe('Windows homes and file names', () => {
  it('defaults the reels folder to Videos\\Reelsmith on Windows, Movies on macOS', () => {
    expect(defaultHome(HOME, 'win32')).toBe('C:\\Users\\me\\Videos\\Reelsmith');
    expect(defaultHome('/home/me', 'linux')).toBe('/home/me/Videos/Reelsmith');
    expect(defaultHome('/Users/me', 'darwin')).toBe('/Users/me/Movies/Reelsmith');
    expect(readConfig({}, HOME, 'win32').home).toBe('C:\\Users\\me\\Videos\\Reelsmith');
  });

  it('accepts a Windows REELSMITH_HOME instead of falling back', () => {
    const config = readConfig({ REELSMITH_HOME: 'D:\\Reels' }, HOME, 'win32');
    expect(config).toMatchObject({ home: 'D:\\Reels', warnings: [] });
  });

  it('names reels from a Windows clip path', () => {
    expect(reelFileName('C:\\clips\\My Take.final.mov')).toBe('My Take.final.mp4');
    expect(reelFileNames('\\\\nas\\media\\take1.mov', ['9:16', '1:1'])).toEqual([
      'take1.mp4',
      'take1 1x1.mp4',
    ]);
  });
});
