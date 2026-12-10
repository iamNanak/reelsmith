import { describe, expect, it } from 'vitest';
import { needsPacketCount, parsePacketCount, parseProbeJson } from './probe-facts.js';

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
  it("reads the file's size from the format when ffprobe gives it", () => {
    const json = JSON.parse(REEL) as { format: Record<string, string> };
    json.format['size'] = '31234567';
    const result = parseProbeJson(JSON.stringify(json));
    expect(result.ok ? result.value.sizeBytes : undefined).toBe(31_234_567);
  });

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
          colorRange: 'tv',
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

  it('leaves the video duration unknown when only the format has one (webm streams have none)', () => {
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
    // The format duration can be the audio's length; consumers fall back to it themselves.
    expect(result.value.video?.durationMs).toBeUndefined();
    expect(result.value.video?.bitDepth).toBe(10);
    expect(result.value.video?.avgFrameRate).toBeUndefined();
    expect(result.value.video?.colorSpace).toBeUndefined();
    expect(result.value.video?.colorRange).toBeUndefined();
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

  it('reads a Matroska/WebM stream DURATION tag as the stream duration', () => {
    const mkv = JSON.stringify({
      streams: [
        { codec_type: 'video', codec_name: 'vp9', tags: { DURATION: '00:01:11.700000000' } },
        { codec_type: 'audio', codec_name: 'opus', tags: { DURATION: '00:01:12.732000000' } },
      ],
      format: { format_name: 'matroska,webm', duration: '72.732000' },
    });
    const result = parseProbeJson(mkv);
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.video?.durationMs).toBe(71700);
    expect(result.value.audio?.durationMs).toBe(72732);
  });

  it('ignores a malformed DURATION tag', () => {
    const mkv = JSON.stringify({
      streams: [{ codec_type: 'video', codec_name: 'vp9', tags: { DURATION: 'soon' } }],
      format: { format_name: 'matroska,webm', duration: '2.0' },
    });
    const result = parseProbeJson(mkv);
    expect(result.ok && result.value.video?.durationMs).toBeUndefined();
  });
});

describe('packet count (only when the video has neither a duration nor nb_frames)', () => {
  it('is needed only when both are unknown', () => {
    expect(needsPacketCount({})).toBe(true);
    expect(needsPacketCount({ durationMs: 2000 })).toBe(false);
    expect(needsPacketCount({ frameCount: 60 })).toBe(false);
  });

  it('reads nb_read_packets from `ffprobe -count_packets` JSON', () => {
    const json = JSON.stringify({ streams: [{ nb_read_packets: '1719' }] });
    expect(parsePacketCount(json)).toBe(1719);
    expect(parsePacketCount(JSON.stringify({ streams: [] }))).toBeUndefined();
    expect(parsePacketCount('not json')).toBeUndefined();
  });
});

describe('attached picture and WebP packet count', () => {
  const mp3 = (disposition: number) =>
    JSON.stringify({
      streams: [
        { codec_type: 'audio', codec_name: 'mp3', sample_rate: '44100', channels: 2 },
        {
          codec_type: 'video',
          codec_name: 'mjpeg',
          width: 500,
          height: 500,
          disposition: { attached_pic: disposition },
        },
      ],
      format: { format_name: 'mp3', duration: '180.0' },
    });

  it('flags a file whose video stream is cover art', () => {
    const result = parseProbeJson(mp3(1));
    expect(result.ok && result.value.attachedPicture).toBe(true);
  });

  it('omits the flag for a real video stream', () => {
    const result = parseProbeJson(mp3(0));
    expect(result.ok && 'attachedPicture' in result.value).toBe(false);
  });

  it('needs a packet count for webp without nb_frames, even with a duration', () => {
    expect(needsPacketCount({ durationMs: 40 }, 'webp_pipe')).toBe(true);
    expect(needsPacketCount({ durationMs: 40, frameCount: 24 }, 'webp_pipe')).toBe(false);
    expect(needsPacketCount({ durationMs: 40 }, 'gif')).toBe(false);
  });
});

describe('cover art beside a real video stream', () => {
  const stream = (codec: string, attached: number) => ({
    codec_type: 'video',
    codec_name: codec,
    width: codec === 'h264' ? 1920 : 500,
    height: codec === 'h264' ? 1080 : 500,
    disposition: { attached_pic: attached },
  });
  const file = (streams: object[]) =>
    parseProbeJson(
      JSON.stringify({
        streams,
        format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '5' },
      }),
    );

  it('h264 plus attached mjpeg is not audio and describes the h264', () => {
    const result = file([stream('h264', 0), stream('mjpeg', 1)]);
    expect(result.ok && 'attachedPicture' in result.value).toBe(false);
    expect(result.ok && result.value.video?.codec).toBe('h264');
  });

  it('cover art listed first still leaves the h264 as the video', () => {
    const result = file([stream('mjpeg', 1), stream('h264', 0)]);
    expect(result.ok && result.value.video?.codec).toBe('h264');
    expect(result.ok && 'attachedPicture' in result.value).toBe(false);
  });
});
