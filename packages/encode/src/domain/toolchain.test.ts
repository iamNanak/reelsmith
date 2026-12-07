import { describe, expect, it } from 'vitest';
import {
  hostOs,
  listedVideoEncoders,
  parseToolchain,
  REQUIRED_FILTERS,
  VIDEO_ENCODER_PREFERENCE,
} from './toolchain.js';

/* Real ffmpeg 9.1 (Homebrew) output, trimmed. */
const version =
  'ffmpeg version 9.1 Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with clang';
const encoders = ` V..... = Video
 ------
 V....D h264_videotoolbox    VideoToolbox H.264 Encoder (codec h264)
 A....D aac                  AAC (Advanced Audio Coding)
 A..... aac_at               aac (AudioToolbox) (codec aac)`;
/* Real BtbN ffmpeg 8.1 win64 output, trimmed; Windows ffmpeg ends lines with \r\n. */
const windowsEncoders = [
  ' V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC (codec h264)',
  ' V....D libopenh264          OpenH264 H.264 / AVC / MPEG-4 AVC (codec h264)',
  ' V....D h264_mf              H264 via MediaFoundation (codec h264)',
  ' A....D aac                  AAC (Advanced Audio Coding)',
  ' A....D aac_mf               AAC via MediaFoundation (codec aac)',
].join('\r\n');
const allFilters = REQUIRED_FILTERS.map((name) => ` .. ${name.padEnd(17)} A->A       x`).join('\n');

describe('parseToolchain', () => {
  it('reports version, encoders and filters when everything is present', () => {
    expect(parseToolchain({ version, encoders, filters: allFilters }, 'darwin')).toEqual({
      ok: true,
      value: {
        ffmpegVersion: '9.1',
        videoEncoder: 'h264_videotoolbox',
        audioEncoder: 'aac_at',
        filters: [...REQUIRED_FILTERS],
      },
    });
  });

  it('fails with TOOL_MISSING naming what is missing', () => {
    const noVt = encoders.replace(/.*h264_videotoolbox.*\n/, '');
    const noLoudnorm = allFilters.replace(/.*loudnorm.*\n?/, '');
    const result = parseToolchain({ version, encoders: noVt, filters: noLoudnorm }, 'darwin');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('TOOL_MISSING');
    expect(result.error.message).toContain('h264_videotoolbox');
    expect(result.error.message).toContain('loudnorm');
    expect(result.error.hint).toMatch(/brew/);
  });

  it('does not mistake a name inside a description for an encoder', () => {
    const fake = ' V....D other    mentions aac_at and h264_videotoolbox';
    const result = parseToolchain({ version, encoders: fake, filters: allFilters }, 'darwin');
    expect(result.ok).toBe(false);
  });

  it('accepts git builds with odd version strings', () => {
    const git = 'ffmpeg version N-112345-gabcdef Copyright';
    const result = parseToolchain({ version: git, encoders, filters: allFilters }, 'darwin');
    expect(result.ok && result.value.ffmpegVersion).toBe('N-112345-gabcdef');
  });

  it('picks Media Foundation and FFmpeg AAC on Windows, never libx264', () => {
    const listings = { version, encoders: windowsEncoders, filters: allFilters };
    const result = parseToolchain(listings, 'win32');
    expect(result.ok && result.value.videoEncoder).toBe('h264_mf');
    expect(result.ok && result.value.audioEncoder).toBe('aac');
  });

  it('picks OpenH264 on Linux and names it when it is missing', () => {
    const listings = { version, encoders: windowsEncoders, filters: allFilters };
    expect(parseToolchain(listings, 'linux')).toMatchObject({
      ok: true,
      value: { videoEncoder: 'libopenh264', audioEncoder: 'aac' },
    });
    const onlyX264 = { ...listings, encoders: windowsEncoders.split('\r\n')[0] ?? '' };
    const result = parseToolchain(onlyX264, 'linux');
    expect(!result.ok && result.error.message).toContain('libopenh264');
    expect(!result.ok && result.error.hint).toMatch(/OpenH264/);
  });
});

describe('encoder choice per OS', () => {
  it('lists the allowed encoders this ffmpeg has, best first', () => {
    expect(listedVideoEncoders(windowsEncoders, 'win32')).toEqual(['h264_mf', 'libopenh264']);
    expect(listedVideoEncoders(windowsEncoders, 'darwin')).toEqual([]);
  });

  it('never prefers a GPL encoder', () => {
    for (const list of Object.values(VIDEO_ENCODER_PREFERENCE)) {
      expect(list.join(' ')).not.toMatch(/libx26[45]/);
    }
  });

  it('maps Node platforms to an OS, treating the BSDs like Linux', () => {
    expect(hostOs('darwin')).toBe('darwin');
    expect(hostOs('win32')).toBe('win32');
    expect(hostOs('linux')).toBe('linux');
    expect(hostOs('freebsd')).toBe('linux');
  });
});
