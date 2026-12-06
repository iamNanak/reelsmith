import { describe, expect, it } from 'vitest';
import { parseToolchain, REQUIRED_ENCODERS, REQUIRED_FILTERS } from './toolchain.js';

/* Real ffmpeg 9.1 (Homebrew) output, trimmed. */
const version =
  'ffmpeg version 9.1 Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with clang';
const encoders = ` V..... = Video
 ------
 V....D h264_videotoolbox    VideoToolbox H.264 Encoder (codec h264)
 A....D aac                  AAC (Advanced Audio Coding)
 A..... aac_at               aac (AudioToolbox) (codec aac)`;
const allFilters = REQUIRED_FILTERS.map((name) => ` .. ${name.padEnd(17)} A->A       x`).join('\n');

describe('parseToolchain', () => {
  it('reports version, encoders and filters when everything is present', () => {
    expect(parseToolchain({ version, encoders, filters: allFilters })).toEqual({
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
    const result = parseToolchain({ version, encoders: noVt, filters: noLoudnorm });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('TOOL_MISSING');
    expect(result.error.message).toContain('h264_videotoolbox');
    expect(result.error.message).toContain('loudnorm');
    expect(result.error.hint).toMatch(/brew/);
  });

  it('does not mistake a name inside a description for an encoder', () => {
    const fake = ' V....D other    mentions aac_at and h264_videotoolbox';
    const result = parseToolchain({ version, encoders: fake, filters: allFilters });
    expect(result.ok).toBe(false);
  });

  it('accepts git builds with odd version strings', () => {
    const git = 'ffmpeg version N-112345-gabcdef Copyright';
    const result = parseToolchain({ version: git, encoders, filters: allFilters });
    expect(result.ok && result.value.ffmpegVersion).toBe('N-112345-gabcdef');
  });

  it('requires the encoders the reel uses', () => {
    expect(REQUIRED_ENCODERS).toEqual(['h264_videotoolbox', 'aac_at']);
  });
});
