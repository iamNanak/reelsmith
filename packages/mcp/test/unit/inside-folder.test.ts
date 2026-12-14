import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import { isInsideFolder } from '../../src/adapters/video/inside-folder.js';

describe('isInsideFolder', () => {
  it('accepts a file in the folder', () => {
    expect(isInsideFolder('/w/dl/x.mp4', '/w/dl', nodePath.posix)).toBe(true);
  });
  it('refuses a sibling folder that shares the prefix', () => {
    expect(isInsideFolder('/w/dl2/x.mp4', '/w/dl', nodePath.posix)).toBe(false);
  });
  it('accepts a folder given with a trailing separator', () => {
    expect(isInsideFolder('/w/dl/x.mp4', '/w/dl/', nodePath.posix)).toBe(true);
  });
  it('refuses the folder itself, a parent and a relative path', () => {
    expect(isInsideFolder('/w/dl', '/w/dl', nodePath.posix)).toBe(false);
    expect(isInsideFolder('/w/x.mp4', '/w/dl', nodePath.posix)).toBe(false);
    expect(isInsideFolder('dl/x.mp4', '/w/dl', nodePath.posix)).toBe(false);
    expect(isInsideFolder('/w/dl/../x.mp4', '/w/dl', nodePath.posix)).toBe(false);
  });
  it('accepts a Windows path with mixed separators and drive case', () => {
    expect(isInsideFolder('c:/Users/me/dl\\x.mp4', 'C:\\Users\\me\\dl', nodePath.win32)).toBe(true);
    expect(isInsideFolder('C:\\Users\\me\\dl\\x.mp4', 'C:\\Users\\me\\dl\\', nodePath.win32)).toBe(
      true,
    );
  });
  it('refuses a Windows sibling prefix and another drive', () => {
    expect(isInsideFolder('C:\\Users\\me\\dl2\\x.mp4', 'C:\\Users\\me\\dl', nodePath.win32)).toBe(
      false,
    );
    expect(isInsideFolder('D:\\Users\\me\\dl\\x.mp4', 'C:\\Users\\me\\dl', nodePath.win32)).toBe(
      false,
    );
  });
});
