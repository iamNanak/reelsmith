import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyTransfer } from '../../src/domain/colour.js';
import { parseProbe } from '../../src/domain/probe.js';
import { displayRotation } from '../../src/domain/rotation.js';

const fixtureDir = join(import.meta.dirname, '../fixtures/probe');

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), 'utf8'));
}

function facts(name: string) {
  const result = parseProbe(fixture(name));
  if (!result.ok) {
    throw new Error(`${name}: ${result.error.message}`);
  }
  return result.value;
}

const golden = readdirSync(fixtureDir)
  .filter((file) => !file.startsWith('synthetic-'))
  .map((file) => file.replace(/\.json$/, ''));

describe('parseProbe on real ffprobe output of every golden clip', () => {
  it('has all 13 golden fixtures', () => {
    expect(golden).toHaveLength(13);
  });

  it.each(golden)('%s parses to plausible facts', (name) => {
    const value = facts(name);
    expect(value.durationMs).toBeGreaterThan(1000);
    expect(value.width).toBeGreaterThan(0);
    expect(value.height).toBeGreaterThan(0);
    expect(value.rotation).toBe(0);
    expect(value.transfer).toBe('sdr');
  });

  it('reads talking-head-01: vertical vp9, 359/12, with audio', () => {
    expect(facts('talking-head-01')).toMatchObject({
      durationMs: 73136,
      width: 480,
      height: 640,
      avgFrameRate: { num: 359, den: 12 },
      rFrameRate: { num: 359, den: 12 },
      hasAudio: true,
      videoCodec: 'vp9',
    });
  });

  it('skips the data stream in fillers-pauses-01 and finds the theora video', () => {
    expect(facts('fillers-pauses-01')).toMatchObject({
      durationMs: 83042,
      width: 768,
      height: 432,
      videoCodec: 'theora',
      hasAudio: true,
    });
  });

  it('reads nb_frames and no audio from backlit-01 (mp4)', () => {
    const value = facts('backlit-01');
    expect(value.frameCount).toBe(293);
    expect(value.hasAudio).toBe(false);
  });

  it('keeps the odd avg rate of podcast-two-speakers-01 for later checks', () => {
    const value = facts('podcast-two-speakers-01');
    expect(value.avgFrameRate).toEqual({ num: 1000, den: 1 });
    expect(value.rFrameRate).toEqual({ num: 30000, den: 1001 });
  });
});

describe('parseProbe on synthetic clips', () => {
  it('swaps display size for a 90° rotation (display matrix rotation 90 = 270 clockwise)', () => {
    expect(facts('synthetic-rotate-90')).toMatchObject({
      width: 1080,
      height: 1920,
      rotation: 270,
    });
  });

  it('swaps display size for a -90 display matrix (phone portrait = 90 clockwise)', () => {
    expect(facts('synthetic-rotate-270')).toMatchObject({
      width: 1080,
      height: 1920,
      rotation: 90,
    });
  });

  it('classifies HLG and PQ', () => {
    expect(facts('synthetic-hlg').transfer).toBe('hlg');
    expect(facts('synthetic-pq').transfer).toBe('pq');
  });

  it('keeps the colour tags and the coded height for stills', () => {
    expect(facts('talking-head-01').streamColour).toEqual({
      colorSpace: 'bt470bg',
      colorRange: 'tv',
      colorTransfer: 'bt709',
      height: 640,
    });
    expect(facts('synthetic-hlg').streamColour).toEqual({
      colorSpace: 'bt2020nc',
      colorRange: 'tv',
      colorTransfer: 'arib-std-b67',
      height: 1080,
    });
    // Untagged: only the coded (not display) height, which decides the matrix guess.
    expect(facts('synthetic-rotate-90').streamColour).toEqual({ height: 1080 });
  });
});

describe('parseProbe failures', () => {
  it('returns CLIP_NO_VIDEO for an audio-only file', () => {
    const result = parseProbe({ streams: [{ codec_type: 'audio' }], format: { duration: '3.0' } });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe('CLIP_NO_VIDEO');
  });

  it('returns INPUT_CORRUPT for a video stream without a size', () => {
    const result = parseProbe({ streams: [{ codec_type: 'video' }], format: { duration: '3.0' } });
    expect(!result.ok && result.error.code).toBe('INPUT_CORRUPT');
  });

  it('returns INPUT_CORRUPT when no duration is known', () => {
    const result = parseProbe({
      streams: [{ codec_type: 'video', width: 10, height: 10 }],
      format: {},
    });
    expect(!result.ok && result.error.code).toBe('INPUT_CORRUPT');
  });

  it('returns INPUT_CORRUPT for something that is not ffprobe JSON', () => {
    expect(parseProbe('nope').ok).toBe(false);
    expect(parseProbe({ streams: 'x' }).ok).toBe(false);
  });

  it('ignores cover art (attached_pic) when looking for video: a song is CLIP_NO_VIDEO', () => {
    const result = parseProbe({
      streams: [
        { codec_type: 'video', width: 600, height: 600, disposition: { attached_pic: 1 } },
        { codec_type: 'audio' },
      ],
      format: { duration: '3.0' },
    });
    expect(!result.ok && result.error.code).toBe('CLIP_NO_VIDEO');
  });
});

describe('displayRotation', () => {
  it('turns the counter-clockwise display matrix angle into clockwise degrees', () => {
    expect(displayRotation({ side_data_list: [{ rotation: -90 }] })).toBe(90);
    expect(displayRotation({ side_data_list: [{ rotation: 90 }] })).toBe(270);
    expect(displayRotation({ side_data_list: [{ rotation: 180 }] })).toBe(180);
    expect(displayRotation({ side_data_list: [{ rotation: -180 }] })).toBe(180);
  });

  it('falls back to the legacy clockwise rotate tag', () => {
    expect(displayRotation({ tags: { rotate: '90' } })).toBe(90);
    expect(displayRotation({ tags: { rotate: '-90' } })).toBe(270);
  });

  it('snaps odd angles to the nearest quarter turn and defaults to 0', () => {
    expect(displayRotation({ side_data_list: [{ rotation: -89.9 }] })).toBe(90);
    expect(displayRotation({})).toBe(0);
    expect(displayRotation({ tags: { rotate: 'abc' } })).toBe(0);
  });
});

describe('classifyTransfer', () => {
  it('maps ffprobe transfer names', () => {
    expect(classifyTransfer('arib-std-b67')).toBe('hlg');
    expect(classifyTransfer('smpte2084')).toBe('pq');
    expect(classifyTransfer('bt709')).toBe('sdr');
    expect(classifyTransfer('smpte170m')).toBe('sdr');
    expect(classifyTransfer(undefined)).toBe('sdr');
  });
});
