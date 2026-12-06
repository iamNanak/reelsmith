import { describe, expect, it } from 'vitest';
import {
  checkAvSync,
  detectBeepOnsets,
  detectFlashOnsets,
  lumaArgs,
  parseMetadataSeries,
  rmsArgs,
} from './av-sync.js';

describe('parseMetadataSeries', () => {
  it('reads one value per frame for the key and ignores other lines', () => {
    const text = [
      'frame:0    pts:0       pts_time:0',
      'lavfi.signalstats.YAVG=16.000',
      'frame:1    pts:1       pts_time:0.0333',
      'lavfi.signalstats.YAVG=235.000',
      'lavfi.astats.Overall.RMS_level=-inf',
    ].join('\n');

    expect(parseMetadataSeries(text, 'lavfi.signalstats.YAVG')).toEqual([16, 235]);
    expect(parseMetadataSeries(text, 'lavfi.astats.Overall.RMS_level')).toEqual([-Infinity]);
  });
});

describe('onset detection', () => {
  it('finds the first frame of each flash, at 30 fps', () => {
    const luma = [16, 16, 235, 16, 16, 235, 235, 16];

    expect(detectFlashOnsets(luma, 30)).toEqual([66.7, 166.7]);
  });

  it('counts a flash on the very first frame', () => {
    expect(detectFlashOnsets([235, 16], 30)).toEqual([0]);
  });

  it('finds the first window of each beep', () => {
    const rms = [-Infinity, -90, -9, -9, -9, -Infinity, -12, -Infinity];

    expect(detectBeepOnsets(rms, 10)).toEqual([20, 60]);
  });
});

describe('checkAvSync', () => {
  it('passes when every beep is within one frame of its flash', () => {
    const result = checkAvSync({ flashesMs: [500, 1500], beepsMs: [510, 1467], fps: 30 });

    expect(result.status).toBe('pass');
    expect(result.metrics).toEqual({ markers: 2, worstOffsetMs: -33 });
  });

  it('fails and says audio is late when a beep trails by more than a frame', () => {
    const result = checkAvSync({ flashesMs: [500, 1500], beepsMs: [500, 1540], fps: 30 });

    expect(result.status).toBe('fail');
    expect(result.detail).toBe('audio is 40 ms late (limit 33.3 ms)');
  });

  it('fails when flashes and beeps do not pair up', () => {
    expect(checkAvSync({ flashesMs: [500], beepsMs: [], fps: 30 }).status).toBe('fail');
    expect(checkAvSync({ flashesMs: [], beepsMs: [], fps: 30 }).status).toBe('fail');
  });
});

describe('measurement arguments', () => {
  it('prints luma per frame and RMS per 10 ms window to stdout', () => {
    expect(lumaArgs('/c.mp4').join(' ')).toContain(
      'metadata=print:key=lavfi.signalstats.YAVG:file=-',
    );
    expect(rmsArgs('/c.mp4').join(' ')).toContain('asetnsamples=n=480:p=0');
  });
});
