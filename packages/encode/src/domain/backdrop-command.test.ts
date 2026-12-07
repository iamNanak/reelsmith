import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  backdropFrameCount,
  backdropVideoFilters,
  buildBackdropCommand,
  ffmpegColours,
} from './backdrop-command.js';

const base = {
  size: canvasSize('9:16'),
  rate: { num: 30, den: 1 },
  frameCount: 90,
  colors: ['0x0B1026', '0x3A1C71', '0x0E7C86'],
  partPath: '/w/story-1/sleep.mp4.part',
  encoders: { video: 'h264_videotoolbox', audio: 'aac_at' },
} as const;

const VIDEO =
  'gradients=s=1080x1920:r=30/1:n=3:c0=0x0B1026:c1=0x3A1C71:c2=0x0E7C86:x0=0:y0=0:x1=1080:y1=1920:speed=0.0015:seed=1,' +
  'vignette=angle=0.5,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1[backdrop_video]';

// Bitrate, 2 s GOP at 30 fps, constant frame rate, 4:2:0 and BT.709 tags: shared by every encoder.
const GRID = [
  ...['-b:v', '10M', '-maxrate', '14M', '-bufsize', '28M', '-g', '60', '-r', '30/1'],
  ...['-fps_mode', 'cfr', '-pix_fmt', 'yuv420p', '-color_range', 'tv'],
  ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
];
const MP4 = ['-movflags', '+faststart', '-f', 'mp4'];

const ENCODER = [
  ...['-c:v', 'h264_videotoolbox', '-allow_sw', '0', '-profile:v', 'high', '-level', '4.2'],
  ...GRID,
  ...['-c:a', 'aac_at', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
  ...MP4,
];

const HEAD = ['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'];

describe('buildBackdropCommand', () => {
  it('writes a silent backdrop: turning gradient, exact frames and exact silence', () => {
    expect(buildBackdropCommand(base)).toEqual([
      ...HEAD,
      '-filter_complex',
      `${VIDEO};anullsrc=r=48000:cl=stereo,atrim=end_sample=144000,aformat=sample_fmts=fltp[silence0]`,
      ...['-map', '[backdrop_video]', '-map', '[silence0]', '-frames:v', '90'],
      ...ENCODER,
      '/w/story-1/sleep.mp4.part',
    ]);
  });

  it('puts the voiceover after a lead-in and pads it with silence to the last frame', () => {
    const voiceover = { path: '/Users/me/My VO.m4a', delayMs: 500 };
    expect(buildBackdropCommand({ ...base, voiceover })).toEqual([
      ...HEAD,
      ...['-i', '/Users/me/My VO.m4a'],
      '-filter_complex',
      `${VIDEO};[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
        'adelay=delays=500:all=1,apad=whole_len=144000,atrim=end_sample=144000,asetpts=N/SR/TB[voice0]',
      ...['-map', '[backdrop_video]', '-map', '[voice0]', '-frames:v', '90'],
      ...ENCODER,
      '/w/story-1/sleep.mp4.part',
    ]);
  });

  it('encodes with Media Foundation and FFmpeg AAC on Windows', () => {
    const win32 = { ...base, encoders: { video: 'h264_mf', audio: 'aac' } } as const;
    const args = buildBackdropCommand(win32);
    expect(args.slice(args.indexOf('-c:v'))).toEqual([
      ...['-c:v', 'h264_mf', '-rate_control', 'u_vbr'],
      ...GRID,
      ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
      ...MP4,
      '/w/story-1/sleep.mp4.part',
    ]);
  });

  it('encodes with OpenH264 and FFmpeg AAC on Linux', () => {
    const linux = { ...base, encoders: { video: 'libopenh264', audio: 'aac' } } as const;
    const args = buildBackdropCommand(linux);
    expect(args.slice(args.indexOf('-c:v'))).toEqual([
      ...['-c:v', 'libopenh264', '-rc_mode', 'bitrate', '-allow_skip_frames', '0'],
      ...GRID,
      ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
      ...MP4,
      '/w/story-1/sleep.mp4.part',
    ]);
  });

  it('matches samples to frames on fractional rates', () => {
    const ntsc = { ...base, rate: { num: 30000, den: 1001 }, frameCount: 300 };
    const graph = buildBackdropCommand(ntsc)[7] ?? '';
    // 300 frames at 29.97 fps = 10.01 s = 480 480 samples.
    expect(graph).toContain('atrim=end_sample=480480');
    expect(graph).toContain('r=30000/1001');
  });
});

describe('backdropVideoFilters', () => {
  it('turns at the same speed per second at any frame rate, sized from the canvas', () => {
    const at60 = backdropVideoFilters({
      size: canvasSize('16:9'),
      rate: { num: 60, den: 1 },
      colors: ['0x000000', '0xFFFFFF'],
    });
    expect(at60[0]).toEqual({
      name: 'gradients',
      args: {
        s: '1920x1080',
        r: '60/1',
        n: 2,
        c0: '0x000000',
        c1: '0xFFFFFF',
        x0: 0,
        y0: 0,
        x1: 1920,
        y1: 1080,
        speed: 0.00075,
        seed: 1,
      },
    });
  });
});

describe('ffmpegColours', () => {
  it('turns #rrggbb into ffmpeg colours', () => {
    expect(ffmpegColours(['#0b1026', '#3A1C71'])).toEqual({
      ok: true,
      value: ['0x0B1026', '0x3A1C71'],
    });
  });

  it('refuses anything else, so nothing odd reaches the filter graph', () => {
    for (const colors of [['#0b1026'], ['red', '#000000'], ['#000000', '#00000g'], ['#000:0']]) {
      const result = ffmpegColours(colors);
      expect(result.ok ? 'ok' : result.error.code).toBe('BACKDROP_INVALID');
    }
  });
});

describe('backdropFrameCount', () => {
  it('covers the length, rounding up to whole frames', () => {
    expect(backdropFrameCount(3000, { num: 30, den: 1 })).toBe(90);
    expect(backdropFrameCount(3001, { num: 30, den: 1 })).toBe(91);
    expect(backdropFrameCount(10_010, { num: 30000, den: 1001 })).toBe(300);
    expect(backdropFrameCount(1, { num: 30, den: 1 })).toBe(1);
  });
});
