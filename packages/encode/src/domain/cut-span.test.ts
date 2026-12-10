import { describe, expect, it } from 'vitest';
import {
  chooseCut,
  cutSpanArgs,
  keptEvenFrames,
  keyframeProbeArgs,
  parseKeyframes,
} from './cut-span.js';

const encoders = { video: 'h264_videotoolbox', audio: 'aac_at' } as const;
const rate = { num: 30, den: 1 };

describe('chooseCut', () => {
  it('copies from the last keyframe at or before the span when it is close', () => {
    expect(chooseCut([596_000, 598_000, 600_000], 599_200)).toEqual({
      mode: 'copy',
      fromMs: 598_000,
    });
    expect(chooseCut([600_000], 600_000)).toEqual({ mode: 'copy', fromMs: 600_000 });
  });

  it('re-encodes from the exact start when no keyframe is near enough', () => {
    expect(chooseCut([590_000], 599_200)).toEqual({ mode: 'encode', fromMs: 599_200 });
    expect(chooseCut([], 10_000)).toEqual({ mode: 'encode', fromMs: 10_000 });
    expect(chooseCut([601_000], 600_000)).toEqual({ mode: 'encode', fromMs: 600_000 });
  });
});

describe('parseKeyframes', () => {
  it('keeps only keyframe packets, sorted, in ms', () => {
    const text = '598.033333,K__\n598.066667,___\n596.000000,K_\n\n';
    expect(parseKeyframes(text)).toEqual([596_000, 598_033]);
  });
});

describe('keyframeProbeArgs', () => {
  it('reads packets only around the span start', () => {
    const args = keyframeProbeArgs('/s.mp4', 600_000);
    expect(args).toContain('596.0000%600.1000');
    expect(args.join(' ')).toContain('packet=pts_time,flags');
  });
});

describe('cutSpanArgs', () => {
  const base = { inPath: '/s.mp4', partPath: '/c.mp4.part', endMs: 660_000, encoders, rate };

  it('stream-copies from just past the keyframe and zeroes the start', () => {
    const args = cutSpanArgs({ ...base, choice: { mode: 'copy', fromMs: 598_000 } });
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual([
      '-ss',
      '598.0005',
      '-t',
      '61.9995',
    ]);
    expect(args.join(' ')).toContain('-c copy -avoid_negative_ts make_zero');
    expect(args.at(-1)).toBe('/c.mp4.part');
  });

  it('re-encodes with the machine encoder, never x264', () => {
    const args = cutSpanArgs({ ...base, choice: { mode: 'encode', fromMs: 599_200 } });
    expect(args).toContain('h264_videotoolbox');
    expect(args).toContain('aac_at');
    expect(args.join(' ')).not.toMatch(/x264|-c copy/u);
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 2)).toEqual(['-ss', '599.2000']);
  });

  it('caps the re-encoded output at the span length as well as the input', () => {
    const args = cutSpanArgs({ ...base, choice: { mode: 'encode', fromMs: 599_200 } });
    const afterInput = args.slice(args.indexOf('-i'));
    expect(afterInput.slice(afterInput.indexOf('-t'), afterInput.indexOf('-t') + 2)).toEqual([
      '-t',
      '60.8000',
    ]);
  });
});

describe('keptEvenFrames', () => {
  const base = { num: 30, den: 1 };

  it('accepts standard rates that agree', () => {
    expect(keptEvenFrames({ avgFrameRate: base, rFrameRate: base })).toBe(true);
    const ntsc = { num: 30000, den: 1001 };
    expect(keptEvenFrames({ avgFrameRate: ntsc, rFrameRate: ntsc })).toBe(true);
  });

  it('refuses an odd average from a copy over a gap', () => {
    const odd = { num: 7741440, den: 258403 };
    expect(keptEvenFrames({ avgFrameRate: odd, rFrameRate: base })).toBe(false);
  });

  it('refuses rates that disagree', () => {
    expect(keptEvenFrames({ avgFrameRate: { num: 25, den: 1 }, rFrameRate: base })).toBe(false);
  });
});
