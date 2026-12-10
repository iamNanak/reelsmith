import { MediaInfoSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  analysisIdOf,
  buildMediaInfo,
  isLongSource,
  MAX_CLIP_MS,
  MAX_SOURCE_MS,
  personMaskPath,
  pickStillTimes,
} from './media-info.js';
import type { ProbeFacts } from './probe.js';

const facts: ProbeFacts = {
  durationMs: 73_136,
  width: 480,
  height: 640,
  rotation: 0,
  avgFrameRate: { num: 359, den: 12 },
  rFrameRate: { num: 359, den: 12 },
  hasAudio: true,
  transfer: 'sdr',
  streamColour: { height: 1920 },
  videoCodec: 'vp9',
  containerFormat: 'matroska,webm',
};
const file = { sizeBytes: 4_412_028, sha256: 'ab'.repeat(32) };

describe('buildMediaInfo', () => {
  it('builds schema-valid media with the snapped frame grid', () => {
    const result = buildMediaInfo({ path: '/clips/th.webm', facts, file });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.frameRate).toEqual({ num: 30000, den: 1001 });
      expect(result.value.fps).toBeCloseTo(29.97, 2);
      expect(result.value.isVfr).toBe(true);
      expect(MediaInfoSchema.safeParse(result.value).success).toBe(true);
    }
  });

  it('uses r_frame_rate when the average is implausible (podcast-two-speakers-01)', () => {
    const result = buildMediaInfo({
      path: '/clips/p.webm',
      facts: {
        ...facts,
        avgFrameRate: { num: 1000, den: 1 },
        rFrameRate: { num: 30000, den: 1001 },
      },
      file,
    });
    expect(result.ok && result.value.frameRate).toEqual({ num: 30000, den: 1001 });
  });

  it('returns FRAME_RATE_UNKNOWN when no rate is usable', () => {
    const noRates: ProbeFacts = {
      durationMs: facts.durationMs,
      width: facts.width,
      height: facts.height,
      rotation: 0,
      hasAudio: true,
      transfer: 'sdr',
      streamColour: { height: 1920 },
      videoCodec: 'vp9',
      containerFormat: 'webm',
    };
    const result = buildMediaInfo({ path: '/clips/x.webm', facts: noRates, file });
    expect(!result.ok && result.error.code).toBe('FRAME_RATE_UNKNOWN');
  });

  it('rejects clips under 1 s and sources over 3 hours', () => {
    const at = (durationMs: number) =>
      buildMediaInfo({ path: '/c.mov', facts: { ...facts, durationMs }, file });
    const short = at(999);
    expect(!short.ok && short.error.code).toBe('CLIP_TOO_SHORT');
    const long = at(MAX_SOURCE_MS + 1);
    expect(!long.ok && long.error.code).toBe('CLIP_TOO_LONG');
    expect(!long.ok && long.error.message).toContain('3 h');
    expect(at(MAX_SOURCE_MS).ok).toBe(true);
    expect(at(2 * 3_600_000).ok).toBe(true);
  });
});

describe('isLongSource', () => {
  it('is true only past the 3-minute reel limit', () => {
    expect(isLongSource(MAX_CLIP_MS)).toBe(false);
    expect(isLongSource(MAX_CLIP_MS + 1)).toBe(true);
  });
});

describe('pickStillTimes', () => {
  it('spreads up to six stills evenly, away from the very start and end', () => {
    expect(pickStillTimes(60_000)).toEqual([5000, 15000, 25000, 35000, 45000, 55000]);
  });

  it('takes fewer stills from short clips', () => {
    expect(pickStillTimes(4000)).toEqual([1000, 3000]);
    expect(pickStillTimes(1500)).toEqual([750]);
  });
});

describe('analysisIdOf', () => {
  it('is stable, readable and changes with the model or pipeline version', () => {
    const id = analysisIdOf({ sha256: file.sha256, model: 'whisper-base.en', pipelineVersion: 1 });
    expect(id).toBe('an-abababababab-whisper-base-en-v1');
    expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(
      analysisIdOf({ sha256: file.sha256, model: 'whisper-small', pipelineVersion: 1 }),
    ).not.toBe(id);
    expect(
      analysisIdOf({ sha256: file.sha256, model: 'whisper-base.en', pipelineVersion: 2 }),
    ).not.toBe(id);
  });
});

describe('personMaskPath', () => {
  it('points into the analysis folder only when the mask is ready', () => {
    expect(personMaskPath({ id: 'an-1', masks: { person: 'ready' } }, '/w')).toBe(
      '/w/an-1/person-mask.mkv',
    );
    expect(personMaskPath({ id: 'an-1', masks: { person: 'unavailable' } }, '/w')).toBeUndefined();
  });
});
