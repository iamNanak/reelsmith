import { engineError, err, ok, type Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { EncodeFailure } from './frame-stream.js';
import { resolveMask } from './source-mask.js';

const analysis = { masks: { person: 'ready' } } as unknown as Analysis;
const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 60, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 1 },
  ],
  frameCount: 60,
  sampleCount: 1,
};
const rate = { num: 30, den: 1 };
const mask: ProbeFacts = {
  formatName: 'matroska',
  durationMs: 2000,
  video: {
    codec: 'ffv1',
    width: 540,
    height: 960,
    displayWidth: 540,
    displayHeight: 960,
    rotation: 0,
    pixFmt: 'gray',
    bitDepth: 8,
  },
};

const probeOf = (result: Awaited<ReturnType<SourceProbe['probe']>>): SourceProbe => ({
  probe: () => Promise.resolve(result),
});

describe('resolveMask', () => {
  const req = { analysis, plan, rate, maskPath: '/w/person-mask.mkv' };

  it('uses a full-length mask with no padding and no warning', async () => {
    const resolved = await resolveMask(probeOf(ok(mask)), req);
    expect(resolved).toEqual({
      input: { path: '/w/person-mask.mkv', padFrames: 0 },
      frames: 60,
      warnings: [],
    });
  });

  it('does not warn when the cut keeps a tail past the video that the mask matches', async () => {
    const tail: FrameSpanPlan = {
      spans: [
        { startFrame: 0, endFrame: 90, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 1 },
      ],
      frameCount: 90,
      sampleCount: 1,
    };
    const resolved = await resolveMask(probeOf(ok(mask)), { ...req, plan: tail, videoFrames: 60 });
    expect(resolved).toEqual({
      input: { path: '/w/person-mask.mkv', padFrames: 32 },
      frames: 60,
      warnings: [],
    });
    const unknown = await resolveMask(probeOf(ok(mask)), { ...req, plan: tail });
    expect(unknown.warnings.map((w) => w.code)).toEqual(['MASK_SHORT']);
  });

  it('turns a damaged mask or one without video into MASK_UNREADABLE, not a failure', async () => {
    const corrupt = await resolveMask(probeOf(err(engineError('INPUT_CORRUPT', 'bad'))), req);
    expect(corrupt.input).toBeUndefined();
    expect(corrupt.warnings.map((w) => w.code)).toEqual(['MASK_UNREADABLE']);
    const audioOnly = await resolveMask(probeOf(ok({ formatName: 'x', durationMs: 1 })), req);
    expect(audioOnly.warnings.map((w) => w.code)).toEqual(['MASK_UNREADABLE']);
  });

  it('lets a cancel through as ABORTED', async () => {
    const probe = probeOf(err(engineError('ABORTED', 'cancelled')));
    await expect(resolveMask(probe, req)).rejects.toBeInstanceOf(EncodeFailure);
  });

  it('does not touch the file without a path', async () => {
    const probe: SourceProbe = { probe: () => Promise.reject(new Error('not called')) };
    expect(await resolveMask(probe, { analysis, plan, rate })).toEqual({ warnings: [] });
  });
});
