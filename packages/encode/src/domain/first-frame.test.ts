import { describe, expect, it } from 'vitest';
import { firstFrameArgs, gridOffset } from './first-frame.js';

const rate = { num: 30, den: 1 };
const probed = (frame: string, start: string): string =>
  `{"frames":[{"best_effort_timestamp_time":"${frame}"}],"format":{"start_time":"${start}"}}`;

describe('firstFrameArgs', () => {
  it("reads one frame of the first video stream and the file's start time as JSON", () => {
    expect(firstFrameArgs('/c.mp4')).toEqual([
      ...['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1'],
      ...['-show_entries', 'frame=best_effort_timestamp_time:format=start_time'],
      ...['-of', 'json', '/c.mp4'],
    ]);
  });
});

describe('gridOffset', () => {
  it('counts grid frames from the file start to the first video frame', () => {
    expect(gridOffset(probed('0.100000', '0.000000'), rate)).toBe(3);
  });

  it('is 0 when the video starts with the file', () => {
    expect(gridOffset(probed('0.100000', '0.100000'), rate)).toBe(0);
  });

  it('is 0 when ffprobe gave nothing', () => {
    expect(gridOffset('{}', rate)).toBe(0);
    expect(gridOffset('not json', rate)).toBe(0);
  });

  it('rounds to the nearest grid frame at 30000/1001', () => {
    expect(gridOffset(probed('0.066733', '0.000000'), { num: 30000, den: 1001 })).toBe(2);
  });
});
