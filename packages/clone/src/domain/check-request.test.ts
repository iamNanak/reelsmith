import { describe, expect, it } from 'vitest';
import { checkRequest, fewReelsIssue } from './check-request.js';

const files = ['/r/a.mp4', '/r/b.mp4', '/r/c.mp4'];
const codes = (request: Parameters<typeof checkRequest>[0]) =>
  checkRequest(request).issues.map((issue) => `${issue.severity}:${issue.code}:${issue.path}`);

describe('checkRequest', () => {
  it('accepts 3–5 local files with a valid id and name', () => {
    const checked = checkRequest({ files, id: 'creator-1', name: 'Creator' });
    expect(checked.issues).toEqual([]);
    expect(checked.reels.map((reel) => reel.index)).toEqual([0, 1, 2]);
  });

  it('rejects a bad id and an empty name with schema paths', () => {
    expect(codes({ files, id: 'Bad Id', name: '' })).toEqual([
      'error:INVALID_PROFILE:id',
      'error:INVALID_PROFILE:name',
    ]);
  });

  it('needs at least one file and at most ten', () => {
    expect(codes({ files: [], id: 'a', name: 'A' })).toEqual(['error:NO_FILES:files']);
    const many = Array.from({ length: 11 }, (_, index) => `/r/${String(index)}.mp4`);
    expect(codes({ files: many, id: 'a', name: 'A' })).toEqual(['error:TOO_MANY_FILES:files']);
    expect(codes({ files: many.slice(0, 6), id: 'a', name: 'A' })).toEqual([
      'warning:MANY_REELS:files',
    ]);
  });

  it('never downloads: links are skipped with a warning', () => {
    const request = { files: ['https://instagram.com/reel/x', ...files], id: 'a', name: 'A' };
    expect(codes(request)).toEqual(['warning:URL_NOT_SUPPORTED:files[0]']);
    expect(checkRequest(request).reels).toHaveLength(3);
  });

  it('counts a repeated file once', () => {
    const request = { files: [...files, '/r/a.mp4'], id: 'a', name: 'A' };
    expect(codes(request)).toEqual(['warning:DUPLICATE_FILE:files[3]']);
  });

  it('warns when fewer than three reels could be measured', () => {
    expect(fewReelsIssue(2)?.code).toBe('FEW_REELS');
    expect(fewReelsIssue(3)).toBeUndefined();
    expect(fewReelsIssue(0)).toBeUndefined();
  });
});
