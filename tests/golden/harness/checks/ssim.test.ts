import { describe, expect, it } from 'vitest';
import { checkFrameCounts, checkSsim, frameCountArgs, parseSsimStats, ssimArgs } from './ssim.js';

const stats = [
  'n:1 Y:0.991212 U:0.994866 V:0.994553 All:0.992337 (21.159876)',
  'n:2 Y:0.981000 U:0.990000 V:0.990000 All:0.984000 (17.958800)',
  'n:3 Y:1.000000 U:1.000000 V:1.000000 All:1.000000 (inf)',
  '',
].join('\n');

describe('parseSsimStats', () => {
  it('reads the frame number and the All score of every line', () => {
    const parsed = parseSsimStats(stats);

    expect(parsed).toEqual({
      ok: true,
      value: [
        { n: 1, all: 0.992337 },
        { n: 2, all: 0.984 },
        { n: 3, all: 1 },
      ],
    });
  });

  it('fails when the text has no SSIM lines', () => {
    expect(parseSsimStats('Error opening input\n')).toEqual({
      ok: false,
      error: 'no SSIM frame lines found in the ssim stats output',
    });
  });
});

describe('checkSsim', () => {
  it('passes when every frame and the mean are above the thresholds', () => {
    const result = checkSsim([
      { n: 1, all: 0.99 },
      { n: 2, all: 0.996 },
    ]);

    expect(result.status).toBe('pass');
    expect(result.metrics).toEqual({ frames: 2, meanSsim: 0.993, minSsim: 0.99, worstFrame: 1 });
  });

  it('fails and names the worst frame when one frame is below the frame threshold', () => {
    const result = checkSsim([
      { n: 1, all: 0.999 },
      { n: 2, all: 0.96 },
      { n: 3, all: 0.999 },
    ]);

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('frame 2');
  });

  it('fails when the mean is too low even though every frame passes', () => {
    const result = checkSsim(
      [
        { n: 1, all: 0.98 },
        { n: 2, all: 0.98 },
      ],
      { frameMin: 0.97, meanMin: 0.985 },
    );

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('mean');
  });

  it('fails when there are no frames to compare', () => {
    expect(checkSsim([]).status).toBe('fail');
  });
});

describe('ssimArgs', () => {
  it('compares the render against the expected file and writes per-frame stats to stdout', () => {
    expect(ssimArgs({ actual: '/a.mp4', expected: '/e.mp4' })).toEqual([
      ...['-hide_banner', '-nostats', '-i', '/a.mp4', '-i', '/e.mp4'],
      ...['-lavfi', '[0:v][1:v]ssim=stats_file=-', '-f', 'null', '-'],
    ]);
  });
});

describe('checkFrameCounts', () => {
  it('fails SSIM with both counts when the reels have different frame counts', () => {
    const result = checkFrameCounts({ actual: 2190, expected: 2202 });

    expect(result).toMatchObject({
      name: 'ssim',
      status: 'fail',
      detail: 'the new reel has 2190 frames, the expected reel has 2202',
      metrics: { frames: 2190, expectedFrames: 2202 },
    });
  });

  it('gives nothing when the counts match, so SSIM runs', () => {
    expect(checkFrameCounts({ actual: 2202, expected: 2202 })).toBeUndefined();
  });
});

describe('frameCountArgs', () => {
  it('counts video packets without decoding', () => {
    expect(frameCountArgs('/a.mp4')).toEqual([
      ...['-v', 'error', '-select_streams', 'v:0', '-count_packets'],
      ...['-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', '/a.mp4'],
    ]);
  });
});
