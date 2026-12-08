import { describe, expect, it } from 'vitest';
import { maskArgs } from './mask-commands.js';
import { onnxMaskArgs } from './onnx-mask-commands.js';

const input = {
  input: '/clips/take 1.mov',
  output: '/work/an-1/person-mask.mkv',
  frameRate: { num: 30000, den: 1001 },
  size: { width: 540, height: 960 },
  frames: 300,
};
const args = onnxMaskArgs(input);

describe('onnxMaskArgs', () => {
  it('decodes the first video stream on the grid, squashed to 256x256 RGB24, up to the frame cap', () => {
    expect(args.decode).toEqual([
      ...['-v', 'error', '-nostdin', '-i', '/clips/take 1.mov', '-map', '0:v:0'],
      ...['-vf', 'fps=30000/1001,scale=256:256:flags=bilinear', '-frames:v', '300'],
      ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
    ]);
  });

  it('scales 256x256 gray masks up to the mask size, chokes the edge, stores FFV1 gray', () => {
    expect(args.encode).toEqual([
      ...['-v', 'error', '-nostdin', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray'],
      ...['-s', '256x256', '-r', '30000/1001', '-i', '-'],
      ...['-vf', 'scale=540:960:flags=bilinear,lut=y=clip(round((val-80)*255/96)\\,0\\,255)'],
      ...['-c:v', 'ffv1', '-pix_fmt', 'gray', '/work/an-1/person-mask.mkv'],
    ]);
  });

  it('writes the same container, codec, pixel format and rate as the Apple Vision pipeline', () => {
    const vision = maskArgs(input).encode;
    const tail = (list: readonly string[]) => list.slice(list.indexOf('-c:v'));
    expect(tail(args.encode)).toEqual(tail(vision));
    expect(args.encode).toContain('30000/1001');
  });
});
