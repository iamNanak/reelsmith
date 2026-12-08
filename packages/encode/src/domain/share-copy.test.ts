import { describe, expect, it } from 'vitest';
import { videoEncoderArgs, type OutputEncoders } from './encoder-args.js';
import {
  MIN_SHARE_KBPS,
  retryKbps,
  SHARE_LIMIT_BYTES,
  shareCopyArgs,
  shareVideoKbps,
} from './share-copy.js';

const ntsc = { num: 30000, den: 1001 };
const mac: OutputEncoders = { video: 'h264_videotoolbox', audio: 'aac_at' };

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at === -1 ? undefined : args[at + 1];
}

describe('shareVideoKbps', () => {
  it('fills 27.5 MB minus the 192k audio and 8k of container', () => {
    // 27.5e6 bytes × 8 / 30 s = 7333 kbit/s, minus 200.
    expect(shareVideoKbps(30_000)).toBe(7133);
    expect(shareVideoKbps(60_000)).toBe(3466);
    expect(shareVideoKbps(45_500)).toBe(4635);
  });

  it('falls under the floor only for reels of about seven minutes or more', () => {
    expect(shareVideoKbps(430_000)).toBeGreaterThanOrEqual(MIN_SHARE_KBPS);
    expect(shareVideoKbps(450_000)).toBeLessThan(MIN_SHARE_KBPS);
  });

  it('never answers more than a positive whole number for a zero length', () => {
    expect(shareVideoKbps(0)).toBe(0);
  });
});

describe('retryKbps', () => {
  it('scales the bitrate by how far the first try overshot, with 5 % to spare', () => {
    expect(retryKbps(7133, 30_000_000)).toBe(Math.floor(7133 * (27.5e6 / 30e6) * 0.95));
  });

  it('is always lower than the first try', () => {
    expect(retryKbps(1000, SHARE_LIMIT_BYTES + 1)).toBeLessThan(1000);
  });
});

describe('shareCopyArgs', () => {
  const args = shareCopyArgs({
    inPath: '/r/take1.mp4',
    partPath: '/r/take1 share.mp4.part',
    encoders: mac,
    rate: ntsc,
    videoKbps: 4000,
  });

  it('reads the finished reel and writes the part file last', () => {
    expect(valueAfter(args, '-i')).toBe('/r/take1.mp4');
    expect(args.at(-1)).toBe('/r/take1 share.mp4.part');
    expect(args).toContain('-y');
  });

  it('re-encodes only the video, at the given bitrate, and copies the audio as is', () => {
    expect(args).toEqual(expect.arrayContaining(['-map', '0:v:0', '-map', '0:a:0?']));
    expect(valueAfter(args, '-c:a')).toBe('copy');
    expect(valueAfter(args, '-b:v')).toBe('4000k');
    expect(valueAfter(args, '-maxrate')).toBe('4000k');
    expect(valueAfter(args, '-bufsize')).toBe('8000k');
    expect(args).not.toContain('-b:a');
  });

  it("keeps the reel's encoder settings, frame grid, colour tags and fast start", () => {
    expect(valueAfter(args, '-c:v')).toBe('h264_videotoolbox');
    expect(valueAfter(args, '-allow_sw')).toBe('0');
    expect(valueAfter(args, '-r')).toBe('30000/1001');
    expect(valueAfter(args, '-colorspace')).toBe('bt709');
    expect(valueAfter(args, '-movflags')).toBe('+faststart');
    expect(valueAfter(args, '-f')).toBe('mp4');
  });

  it('uses each allowed encoder with the share bitrate', () => {
    for (const video of ['h264_mf', 'libopenh264'] as const) {
      const other = shareCopyArgs({
        inPath: '/a.mp4',
        partPath: '/b.part',
        encoders: { video, audio: 'aac' },
        rate: ntsc,
        videoKbps: 900,
      });
      expect(valueAfter(other, '-c:v')).toBe(video);
      expect(valueAfter(other, '-b:v')).toBe('900k');
    }
  });
});

describe('videoEncoderArgs default bitrate', () => {
  it('still writes reels at 10 Mb/s, peaking at 14', () => {
    const args = videoEncoderArgs('h264_videotoolbox', ntsc);
    expect(valueAfter(args, '-b:v')).toBe('10M');
    expect(valueAfter(args, '-maxrate')).toBe('14M');
    expect(valueAfter(args, '-bufsize')).toBe('28M');
  });
});
