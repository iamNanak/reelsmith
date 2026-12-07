import { describe, expect, it } from 'vitest';
import { parentDir } from './output-checks.js';

describe('parentDir (folder whose free space is checked)', () => {
  it('handles POSIX paths', () => {
    expect(parentDir('/Users/me/Movies/Reelsmith/take1.mp4')).toBe('/Users/me/Movies/Reelsmith');
    expect(parentDir('/take1.mp4')).toBe('/');
  });

  it('handles Windows drive and UNC paths', () => {
    expect(parentDir('C:\\Users\\me\\Videos\\Reelsmith\\take1.mp4')).toBe(
      'C:\\Users\\me\\Videos\\Reelsmith',
    );
    expect(parentDir('C:\\take1.mp4')).toBe('C:\\');
    expect(parentDir('C:/Users/me/take1.mp4')).toBe('C:/Users/me');
    expect(parentDir('\\\\server\\share\\take1.mp4')).toBe('\\\\server\\share');
  });
});
