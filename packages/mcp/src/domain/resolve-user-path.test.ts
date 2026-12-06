import { describe, expect, it } from 'vitest';
import { isInside, normalizePath, resolveUserPath } from './resolve-user-path.js';

const HOME = '/Users/me';

function resolved(raw: string): string {
  const result = resolveUserPath(raw, HOME);
  if (!result.ok) {
    throw new Error(`expected ok, got ${result.error.code}`);
  }
  return result.value;
}

describe('resolveUserPath', () => {
  it('keeps a plain absolute path', () => {
    expect(resolved('/Users/me/Desktop/take1.mov')).toBe('/Users/me/Desktop/take1.mov');
  });

  it('strips surrounding quotes and whitespace', () => {
    expect(resolved('  "/Users/me/My Movie.mov" ')).toBe('/Users/me/My Movie.mov');
    expect(resolved("'/Users/me/a.mov'")).toBe('/Users/me/a.mov');
  });

  it('reads file:// URLs, including percent-encoding and localhost', () => {
    expect(resolved('file:///Users/me/My%20Movie.mov')).toBe('/Users/me/My Movie.mov');
    expect(resolved('file://localhost/Users/me/a.mov')).toBe('/Users/me/a.mov');
  });

  it('expands ~ and ~/', () => {
    expect(resolved('~/Desktop/take1.mov')).toBe('/Users/me/Desktop/take1.mov');
    expect(resolved('~')).toBe('/Users/me');
  });

  it('unescapes shell-escaped spaces from terminal drag and drop', () => {
    expect(resolved('/Users/me/My\\ Movie\\ \\(1\\).mov')).toBe('/Users/me/My Movie (1).mov');
  });

  it('keeps non-ASCII and /Volumes paths', () => {
    expect(resolved('/Volumes/SSD/वीडियो/टेक.mov')).toBe('/Volumes/SSD/वीडियो/टेक.mov');
  });

  it('normalises dots and double slashes', () => {
    expect(resolved('/Users/me//Desktop/./x/../take1.mov')).toBe('/Users/me/Desktop/take1.mov');
  });

  it('rejects a relative path with a hint', () => {
    const result = resolveUserPath('Desktop/take1.mov', HOME);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PATH_RELATIVE');
      expect(result.error.hint).toContain('~/Desktop/take1.mov');
    }
  });

  it('rejects an empty path', () => {
    const result = resolveUserPath('  ""  ', HOME);
    expect(result.ok ? '' : result.error.code).toBe('PATH_EMPTY');
  });
});

describe('normalizePath and isInside', () => {
  it('cannot climb above the root', () => {
    expect(normalizePath('/../../etc')).toBe('/etc');
  });

  it('checks containment by whole folder names', () => {
    expect(isInside('/a/b/c.mp4', '/a/b')).toBe(true);
    expect(isInside('/a/bc/c.mp4', '/a/b')).toBe(false);
    expect(isInside('/a/b', '/a/b/')).toBe(true);
    expect(isInside('/a/b', '/a/b')).toBe(true);
  });
});
