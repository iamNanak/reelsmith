import { describe, expect, it } from 'vitest';
import { aacArgs, ENCODER_IDS, mp4Args, outputArgs, videoToolboxH264 } from './encoder-args.js';

const ntsc = { num: 30000, den: 1001 };
const GPL_ENCODERS = /libx26[45]/;

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at === -1 ? undefined : args[at + 1];
}

describe('videoToolboxH264', () => {
  const args = videoToolboxH264(ntsc);

  it('uses hardware H.264 High 4.2 with no software fallback', () => {
    expect(valueAfter(args, '-c:v')).toBe('h264_videotoolbox');
    expect(valueAfter(args, '-profile:v')).toBe('high');
    expect(valueAfter(args, '-level')).toBe('4.2');
    expect(valueAfter(args, '-allow_sw')).toBe('0');
  });

  it('caps bitrate at 10 Mb/s average, 14 Mb/s peak', () => {
    expect(valueAfter(args, '-b:v')).toBe('10M');
    expect(valueAfter(args, '-maxrate')).toBe('14M');
  });

  it('puts a keyframe every 2 seconds at the exact frame rate', () => {
    expect(valueAfter(args, '-g')).toBe('60');
    expect(valueAfter(args, '-r')).toBe('30000/1001');
    expect(valueAfter(args, '-fps_mode')).toBe('cfr');
    expect(valueAfter(videoToolboxH264({ num: 25, den: 1 }), '-g')).toBe('50');
  });

  it('tags the output BT.709, limited range, 4:2:0', () => {
    expect(valueAfter(args, '-pix_fmt')).toBe('yuv420p');
    expect(valueAfter(args, '-color_primaries')).toBe('bt709');
    expect(valueAfter(args, '-color_trc')).toBe('bt709');
    expect(valueAfter(args, '-colorspace')).toBe('bt709');
    expect(valueAfter(args, '-color_range')).toBe('tv');
  });
});

describe('audio and container', () => {
  it('encodes AAC with Apple AudioToolbox at 192k, 48 kHz stereo', () => {
    const args = aacArgs();
    expect(valueAfter(args, '-c:a')).toBe('aac_at');
    expect(valueAfter(args, '-b:a')).toBe('192k');
    expect(valueAfter(args, '-ar')).toBe('48000');
    expect(valueAfter(args, '-ac')).toBe('2');
  });

  it('writes an MP4 with the index at the front for fast start', () => {
    expect(mp4Args()).toEqual(['-movflags', '+faststart', '-f', 'mp4']);
  });

  it('combines video, audio and container args', () => {
    expect(outputArgs(ntsc)).toEqual([...videoToolboxH264(ntsc), ...aacArgs(), ...mp4Args()]);
  });
});

describe('licence guard: no GPL encoders', () => {
  it('no encoder id is x264/x265', () => {
    for (const id of ENCODER_IDS) expect(id).not.toMatch(GPL_ENCODERS);
  });

  it('no produced arg list contains libx264 or libx265', () => {
    for (const rate of [ntsc, { num: 24, den: 1 }, { num: 60, den: 1 }]) {
      expect(outputArgs(rate).join(' ')).not.toMatch(GPL_ENCODERS);
    }
  });
});
