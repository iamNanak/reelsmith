import { describe, expect, it } from 'vitest';
import { parseProbeJson } from './probe-facts.js';

/** Real ffprobe output for a reel this package encoded (trimmed to the fields we read). */
const REEL = JSON.stringify({
  streams: [
    {
      index: 0,
      codec_name: 'h264',
      profile: 'High',
      codec_type: 'video',
      width: 1080,
      height: 1920,
      sample_aspect_ratio: '1:1',
      pix_fmt: 'yuv420p',
      color_range: 'tv',
      color_space: 'bt709',
      color_transfer: 'bt709',
      color_primaries: 'bt709',
      r_frame_rate: '30000/1001',
      avg_frame_rate: '30000/1001',
      duration: '4.004000',
      bits_per_raw_sample: '8',
      nb_frames: '120',
    },
    {
      index: 1,
      codec_name: 'aac',
      profile: 'LC',
      codec_type: 'audio',
      sample_rate: '48000',
      channels: 2,
      r_frame_rate: '0/0',
      avg_frame_rate: '0/0',
      duration: '4.004000',
      nb_frames: '189',
    },
  ],
  format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '4.004000' },
});

describe('parseProbeJson', () => {
  it('reads video and audio facts', () => {
    const result = parseProbeJson(REEL);
    expect(result).toEqual({
      ok: true,
      value: {
        formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
        durationMs: 4004,
        video: {
          codec: 'h264',
          width: 1080,
          height: 1920,
          displayWidth: 1080,
          displayHeight: 1920,
          rotation: 0,
          pixFmt: 'yuv420p',
          bitDepth: 8,
          colorSpace: 'bt709',
          colorTransfer: 'bt709',
          avgFrameRate: { num: 30000, den: 1001 },
          rFrameRate: { num: 30000, den: 1001 },
          frameCount: 120,
          durationMs: 4004,
        },
        audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationMs: 4004 },
      },
    });
  });

  it('falls back to the format duration (webm streams have none) and skips missing fields', () => {
    const webm = JSON.stringify({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'vp9',
          width: 480,
          height: 640,
          pix_fmt: 'yuv420p10le',
          avg_frame_rate: '0/0',
          r_frame_rate: '359/12',
        },
      ],
      format: { format_name: 'matroska,webm', duration: '73.136000' },
    });
    const result = parseProbeJson(webm);
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.durationMs).toBe(73136);
    expect(result.value.audio).toBeUndefined();
    expect(result.value.video?.durationMs).toBe(73136);
    expect(result.value.video?.bitDepth).toBe(10);
    expect(result.value.video?.avgFrameRate).toBeUndefined();
    expect(result.value.video?.colorSpace).toBeUndefined();
  });

  it('swaps display size for 90° rotation and applies the pixel aspect ratio', () => {
    const rotated = JSON.stringify({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'hevc',
          width: 1920,
          height: 1080,
          sample_aspect_ratio: '4:3',
          pix_fmt: 'yuv420p',
          side_data_list: [{ side_data_type: 'Display Matrix', rotation: -90 }],
        },
      ],
      format: { format_name: 'mov', duration: '1.0' },
    });
    const result = parseProbeJson(rotated);
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.video).toMatchObject({
      rotation: 270,
      displayWidth: 1080,
      displayHeight: 2560,
    });
  });

  it('only reads the first video and first audio stream (extra data streams are ignored)', () => {
    const extra = JSON.parse(REEL) as { streams: object[] };
    extra.streams.push({ codec_type: 'data', codec_name: 'bin_data' });
    extra.streams.push({ codec_type: 'video', codec_name: 'mjpeg', width: 1, height: 1 });
    const result = parseProbeJson(JSON.stringify(extra));
    expect(result.ok && result.value.video?.codec).toBe('h264');
  });

  it('fails with INPUT_CORRUPT on unparseable output', () => {
    const result = parseProbeJson('not json');
    expect(result.ok ? undefined : result.error.code).toBe('INPUT_CORRUPT');
  });
});
