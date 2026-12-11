import { describe, expect, it } from 'vitest';
import {
  aacArgs,
  aacPrimingSamples,
  draftMime,
  draftVideoArgs,
  ENCODER_IDS,
  mediaFoundationH264,
  mp4Args,
  openH264,
  outputArgs,
  videoEncoderArgs,
  videoToolboxH264,
  type OutputEncoders,
} from './encoder-args.js';

const ntsc = { num: 30000, den: 1001 };
const GPL_ENCODERS = /libx26[45]/;
const mac: OutputEncoders = { video: 'h264_videotoolbox', audio: 'aac_at' };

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

describe('Windows and Linux encoders', () => {
  it('uses Media Foundation with unconstrained VBR at the same bitrate and grid', () => {
    const args = mediaFoundationH264(ntsc);
    expect(valueAfter(args, '-c:v')).toBe('h264_mf');
    expect(valueAfter(args, '-rate_control')).toBe('u_vbr');
    expect(valueAfter(args, '-b:v')).toBe('10M');
    expect(valueAfter(args, '-g')).toBe('60');
    expect(valueAfter(args, '-r')).toBe('30000/1001');
    expect(valueAfter(args, '-colorspace')).toBe('bt709');
  });

  it('uses OpenH264 in bitrate mode without skipped frames', () => {
    const args = openH264(ntsc);
    expect(valueAfter(args, '-c:v')).toBe('libopenh264');
    expect(valueAfter(args, '-rc_mode')).toBe('bitrate');
    expect(valueAfter(args, '-allow_skip_frames')).toBe('0');
    expect(valueAfter(args, '-maxrate')).toBe('14M');
    expect(valueAfter(args, '-fps_mode')).toBe('cfr');
  });

  it('picks the args by encoder id, with shared settings for NVENC and QSV', () => {
    expect(videoEncoderArgs('h264_videotoolbox', ntsc)).toEqual(videoToolboxH264(ntsc));
    expect(videoEncoderArgs('libopenh264', ntsc)).toEqual(openH264(ntsc));
    const nvenc = videoEncoderArgs('h264_nvenc', ntsc);
    expect(valueAfter(nvenc, '-c:v')).toBe('h264_nvenc');
    expect(valueAfter(nvenc, '-b:v')).toBe('10M');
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

  it('uses the FFmpeg AAC encoder off macOS with the same settings', () => {
    expect(aacArgs('aac')).toEqual(['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']);
  });

  it('combines video, audio and container args', () => {
    expect(outputArgs(ntsc, mac)).toEqual([...videoToolboxH264(ntsc), ...aacArgs(), ...mp4Args()]);
    expect(outputArgs(ntsc, { video: 'h264_mf', audio: 'aac' })).toEqual([
      ...mediaFoundationH264(ntsc),
      ...aacArgs('aac'),
      ...mp4Args(),
    ]);
  });
});

describe('licence guard: no GPL encoders', () => {
  it('no encoder id is x264/x265', () => {
    for (const id of ENCODER_IDS) expect(id).not.toMatch(GPL_ENCODERS);
  });

  it('no produced arg list contains libx264 or libx265', () => {
    for (const rate of [ntsc, { num: 24, den: 1 }, { num: 60, den: 1 }]) {
      for (const video of ENCODER_IDS) {
        expect(outputArgs(rate, { video, audio: 'aac' }).join(' ')).not.toMatch(GPL_ENCODERS);
      }
    }
  });
});

describe('draftVideoArgs', () => {
  it('encodes VideoToolbox drafts in real time, no B-frames, 4 Mb/s, a keyframe each second', () => {
    expect(draftVideoArgs('h264_videotoolbox', { num: 15, den: 1 })).toEqual([
      ...['-c:v', 'h264_videotoolbox', '-allow_sw', '0', '-realtime', '1'],
      ...['-profile:v', 'high', '-level', '4.2', '-bf', '0', '-b:v', '4M'],
      ...['-g', '15', '-r', '15/1'],
      ...['-fps_mode', 'cfr', '-pix_fmt', 'yuv420p', '-color_range', 'tv'],
      ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
    ]);
  });

  it('keeps each encoder its own rate control', () => {
    expect(draftVideoArgs('libopenh264', ntsc).slice(0, 8)).toEqual([
      ...['-c:v', 'libopenh264', '-rc_mode', 'bitrate', '-allow_skip_frames', '0'],
      ...['-b:v', '4M'],
    ]);
    expect(draftVideoArgs('h264_mf', { num: 15, den: 1 }).slice(0, 6)).toEqual([
      ...['-c:v', 'h264_mf', '-rate_control', 'u_vbr', '-bf', '0'],
    ]);
    // h264_mf takes no level option and writes Baseline unless asked (FFmpeg mfenc.c).
    expect(draftVideoArgs('h264_mf', { num: 15, den: 1 })).not.toContain('-profile:v');
  });

  it('rounds the one-second keyframe interval on fractional rates and caps no peak', () => {
    for (const id of ENCODER_IDS) {
      const args = draftVideoArgs(id, ntsc);
      expect(valueAfter(args, '-g')).toBe('30');
      expect(args).not.toContain('-maxrate');
    }
  });
});

describe('draftMime', () => {
  it('names the profile each encoder writes, at a level covering 1080×1920 at 60 fps', () => {
    expect(draftMime('h264_videotoolbox')).toBe('video/mp4; codecs="avc1.64002A"');
    expect(draftMime('h264_mf')).toBe('video/mp4; codecs="avc1.42E02A"');
    expect(draftMime('libopenh264')).toBe('video/mp4; codecs="avc1.42E02A"');
  });
});

describe('aacPrimingSamples', () => {
  it('is the encoder delay each AAC encoder puts before the first sample', () => {
    expect(aacPrimingSamples('aac_at')).toBe(2112);
    expect(aacPrimingSamples('aac')).toBe(1024);
  });
});
