import { FaceTrackSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  buildFaceTrack,
  faceDecodeArgs,
  FACE_FRAME_BYTES,
  faceSampleCount,
  letterboxFor,
  splitFaceFrame,
  toFrameBox,
} from './face-track.js';

describe('letterboxFor', () => {
  it('fits a portrait frame into 128x128, centred left to right', () => {
    expect(letterboxFor({ width: 1080, height: 1920 })).toEqual({
      width: 72,
      height: 128,
      left: 28,
      top: 0,
    });
  });

  it('fits a landscape frame, centred top to bottom', () => {
    expect(letterboxFor({ width: 1920, height: 1080 })).toEqual({
      width: 128,
      height: 72,
      left: 0,
      top: 28,
    });
  });
});

describe('faceDecodeArgs', () => {
  it('samples at 10 fps into a stacked frame: the 256 square over the 128 square, as RGB24', () => {
    const args = faceDecodeArgs({
      input: '/c.mov',
      display: { width: 1080, height: 1920 },
      durationMs: 2050,
    });
    expect(args).toContain(
      'fps=10,split[a][b];[a]scale=144:256:flags=bilinear,pad=256:256:56:0:black[l];' +
        '[b]scale=72:128:flags=bilinear,pad=128:128:28:0:black,pad=256:128:0:0:black[s];[l][s]vstack',
    );
    expect(args.slice(args.indexOf('-frames:v'), args.indexOf('-frames:v') + 2)).toEqual([
      '-frames:v',
      '21',
    ]);
    expect(args.slice(-5)).toEqual(['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  });

  it('counts at least one sample', () => {
    expect(faceSampleCount(0)).toBe(1);
    expect(faceSampleCount(100)).toBe(1);
    expect(faceSampleCount(101)).toBe(2);
  });
});

describe('splitFaceFrame', () => {
  it('takes the top 256 square and the left half of the strip below it', () => {
    const frame = new Uint8Array(FACE_FRAME_BYTES);
    const longBytes = 256 * 256 * 3;
    frame.fill(1, 0, longBytes);
    frame[longBytes] = 7; // short square, first pixel
    frame[longBytes + 128 * 3] = 9; // right half of the strip: padding, not short input
    frame[longBytes + 256 * 3 * 127 + 127 * 3] = 5; // short square, last pixel
    const { long, short } = splitFaceFrame(frame);
    expect(long).toHaveLength(longBytes);
    expect(long.every((v) => v === 1)).toBe(true);
    expect(short).toHaveLength(128 * 128 * 3);
    expect(short[0]).toBe(7);
    expect(short.includes(9)).toBe(false);
    expect(short[short.length - 3]).toBe(5);
  });
});

describe('toFrameBox', () => {
  const portrait = letterboxFor({ width: 1080, height: 1920 });

  it('undoes the letterbox: a box over the whole picture is the whole frame', () => {
    const box = toFrameBox({ x: 28 / 128, y: 0, w: 72 / 128, h: 1 }, portrait);
    expect(box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('clips boxes that reach into the padding', () => {
    const box = toFrameBox({ x: 0, y: 0.25, w: 64 / 128, h: 0.25 }, portrait);
    expect(box?.x).toBe(0);
    expect(box?.w).toBeCloseTo(36 / 72, 6);
    expect(box?.y).toBeCloseTo(0.25, 6);
  });

  it('drops a box that lies wholly in the padding', () => {
    expect(toFrameBox({ x: 0, y: 0, w: 20 / 128, h: 0.5 }, portrait)).toBeUndefined();
  });
});

describe('buildFaceTrack', () => {
  const box = { x: 0.4, y: 0.2, w: 0.2, h: 0.15 };

  it('gives one sample per frame at 100 ms steps, valid under FaceTrackSchema', () => {
    const { track, status } = buildFaceTrack([box, undefined, box], 1000);
    expect(status).toBe('ready');
    expect(track.samples).toEqual([{ atMs: 0, box }, { atMs: 100 }, { atMs: 200, box }]);
    expect(FaceTrackSchema.safeParse(track).success).toBe(true);
  });

  it("is 'none' when no sample saw a face and never times a sample past the end", () => {
    const { track, status } = buildFaceTrack([undefined, undefined, undefined], 150);
    expect(status).toBe('none');
    expect(track.samples.map((sample) => sample.atMs)).toEqual([0, 100, 150]);
  });
});
