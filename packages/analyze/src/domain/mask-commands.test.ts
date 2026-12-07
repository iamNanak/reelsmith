import { describe, expect, it } from 'vitest';
import { countFramesArgs, maskArgs } from './mask-commands.js';

const args = maskArgs({
  input: '/clips/take 1.mov',
  output: '/work/an-1/person-mask.mkv',
  frameRate: { num: 30000, den: 1001 },
  size: { width: 540, height: 960 },
  frames: 300,
});

describe('maskArgs', () => {
  it('decodes only the first video stream, on the grid, at mask size, up to the grid frame count, as BGRA', () => {
    expect(args.decode).toEqual([
      ...['-v', 'error', '-nostdin', '-i', '/clips/take 1.mov', '-map', '0:v:0'],
      ...['-vf', 'fps=30000/1001,scale=540:960:flags=bilinear', '-frames:v', '300'],
      ...['-pix_fmt', 'bgra', '-f', 'rawvideo', '-'],
    ]);
  });

  it('asks the helper for balanced masks at the same size in and out', () => {
    expect(args.segment).toEqual([
      ...['segment', '--in-size', '540x960', '--out-size', '540x960'],
      ...['--quality', 'balanced'],
    ]);
  });

  it('stores gray frames from stdin as FFV1 at the grid rate', () => {
    expect(args.encode).toEqual([
      ...['-v', 'error', '-nostdin', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray'],
      ...['-s', '540x960', '-r', '30000/1001', '-i', '-'],
      ...['-c:v', 'ffv1', '-pix_fmt', 'gray', '/work/an-1/person-mask.mkv'],
    ]);
  });
});

describe('countFramesArgs', () => {
  it('decodes every frame of the first video stream and prints JSON', () => {
    const list = countFramesArgs('/m.mkv');
    expect(list).toContain('-count_frames');
    expect(list.at(-1)).toBe('/m.mkv');
    expect(list).toContain('json');
  });
});
