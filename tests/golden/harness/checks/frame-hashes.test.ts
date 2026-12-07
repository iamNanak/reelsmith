import { describe, expect, it } from 'vitest';
import { checkDeterminism, framemd5Args, parseFramemd5 } from './frame-hashes.js';

const framemd5 = [
  '#format: frame checksums',
  '#version: 2',
  '#tb 0: 1/30',
  '#stream#, dts,        pts, duration,     size, hash',
  '0,          0,          0,        1,  3110400, 0f343b0931126a20f133d67c2b018a3b',
  '0,          1,          1,        1,  3110400, 7d8e0b0a11e1d2c3f4a5b6c7d8e9f0a1',
  '',
].join('\n');

describe('parseFramemd5', () => {
  it('reads one hash per decoded frame and ignores comments', () => {
    expect(parseFramemd5(framemd5)).toEqual({
      ok: true,
      value: ['0f343b0931126a20f133d67c2b018a3b', '7d8e0b0a11e1d2c3f4a5b6c7d8e9f0a1'],
    });
  });

  it('fails when there are no frame lines', () => {
    expect(parseFramemd5('#format: frame checksums\n').ok).toBe(false);
  });
});

describe('checkDeterminism', () => {
  it('passes when both renders decode to the same frames', () => {
    const result = checkDeterminism(['a', 'b', 'c'], ['a', 'b', 'c']);

    expect(result).toMatchObject({ status: 'pass', metrics: { frames: 3, differing: 0 } });
  });

  it('fails naming the first frame that differs', () => {
    const result = checkDeterminism(['a', 'b', 'c'], ['a', 'x', 'y']);

    expect(result.status).toBe('fail');
    expect(result.detail).toBe('2 of 3 frames differ between two renders; first at frame 1');
  });

  it('fails when the two renders have different frame counts', () => {
    const result = checkDeterminism(['a', 'b'], ['a']);

    expect(result.detail).toBe('the two renders have 2 and 1 frames');
  });
});

describe('framemd5Args', () => {
  it('hashes decoded video frames only, so container bytes do not matter', () => {
    expect(framemd5Args('/tmp/a.mp4')).toEqual([
      ...['-v', 'error', '-i', '/tmp/a.mp4', '-map', '0:v:0'],
      ...['-f', 'framemd5', '-'],
    ]);
  });
});
