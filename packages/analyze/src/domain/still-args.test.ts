import type { StreamColour } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { stillArgs } from './still-args.js';

const FLAGS = 'flags=lanczos+accurate_rnd+full_chroma_int';
const OUT = 'out_range=full:out_color_matrix=bt601,format=yuv420p';

function filtersFor(colour: StreamColour): string | undefined {
  const args = stillArgs({ input: '/clips/a b.mov', atMs: 1500, output: '/w/s.jpg', colour });
  return args[args.indexOf('-vf') + 1];
}

const scaleReading = (matrix: string, range: string) =>
  `scale=w='min(720,iw)':h=-2:${FLAGS}:in_color_matrix=${matrix}:in_range=${range}:${OUT}`;

describe('stillArgs', () => {
  it('seeks, takes one frame of the first video stream and writes a JPEG', () => {
    const colour = { colorSpace: 'bt709', colorRange: 'tv', height: 1920 };
    expect(stillArgs({ input: '/clips/a b.mov', atMs: 1500, output: '/w/s.jpg', colour })).toEqual([
      ...['-nostdin', '-v', 'error', '-y', '-ss', '1.500', '-i', '/clips/a b.mov'],
      ...['-map', '0:v:0', '-frames:v', '1', '-vf', scaleReading('bt709', 'tv')],
      ...['-c:v', 'mjpeg', '-q:v', '3', '/w/s.jpg'],
    ]);
  });

  it('reads a tagged BT.601 stream with its matrix', () => {
    expect(filtersFor({ colorSpace: 'smpte170m', colorRange: 'tv', height: 480 })).toBe(
      scaleReading('smpte170m', 'tv'),
    );
  });

  it('reads untagged SD as BT.601 and untagged HD as BT.709, both limited range', () => {
    expect(filtersFor({ height: 360 })).toBe(scaleReading('smpte170m', 'tv'));
    expect(filtersFor({ colorSpace: 'unknown', height: 1080 })).toBe(scaleReading('bt709', 'tv'));
  });

  it('reads a full-range (pc) stream as full range', () => {
    expect(filtersFor({ colorSpace: 'bt709', colorRange: 'pc', height: 1080 })).toBe(
      scaleReading('bt709', 'pc'),
    );
  });

  it('takes HDR through the reel’s BT.2020 → BT.709 approximation first', () => {
    expect(filtersFor({ colorSpace: 'bt2020nc', colorTransfer: 'smpte2084', height: 2160 })).toBe(
      'format=yuv420p10le,colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb,' +
        scaleReading('bt709', 'tv'),
    );
  });
});
