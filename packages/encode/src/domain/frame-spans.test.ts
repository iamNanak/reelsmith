import type { TimelineSegment } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { frameSpans } from './frame-spans.js';
import { frameToSample } from './rational.js';

const ntsc = { num: 30000, den: 1001 };
const grid = { rate: ntsc, sampleRate: 48_000 };

/** 41 kept segments of uneven, non-frame-aligned lengths: 40 cuts in a ~3-minute clip. */
function fortyCutSegments(): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let source = 0;
  let output = 0;
  for (let i = 0; i <= 40; i += 1) {
    const length = 2000 + ((i * 337) % 1500) + (i % 7);
    segments.push({ sourceStartMs: source, sourceEndMs: source + length, outputStartMs: output });
    source += length + 250 + ((i * 91) % 400);
    output += length;
  }
  return segments;
}

describe('frameSpans', () => {
  it('keeps total audio within 1 sample of total video at 29.97 with 40 cuts', () => {
    const plan = frameSpans(fortyCutSegments(), grid);
    expect(plan.spans).toHaveLength(41);
    const exactSamples = (plan.frameCount * ntsc.den * 48_000) / ntsc.num;
    expect(Math.abs(plan.sampleCount - exactSamples)).toBeLessThanOrEqual(1);
    const summed = plan.spans.reduce((sum, span) => sum + span.sampleCount, 0);
    expect(summed).toBe(plan.sampleCount);
  });

  it('starts every span on the audio sample of its source frame and output frame', () => {
    const plan = frameSpans(fortyCutSegments(), grid);
    let outputSample = 0;
    for (const span of plan.spans) {
      expect(span.sourceStartSample).toBe(frameToSample(span.startFrame, ntsc, 48_000));
      expect(outputSample).toBe(frameToSample(span.outputStartFrame, ntsc, 48_000));
      outputSample += span.sampleCount;
    }
  });

  it('numbers output frames contiguously', () => {
    const plan = frameSpans(fortyCutSegments(), grid);
    let next = 0;
    for (const span of plan.spans) {
      expect(span.outputStartFrame).toBe(next);
      next += span.endFrame - span.startFrame;
    }
    expect(next).toBe(plan.frameCount);
  });

  it('drops segments shorter than half a frame', () => {
    const plan = frameSpans(
      [
        { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
        { sourceStartMs: 1500, sourceEndMs: 1510, outputStartMs: 1000 },
      ],
      { rate: { num: 30, den: 1 }, sampleRate: 48_000 },
    );
    expect(plan.spans).toEqual([
      {
        startFrame: 0,
        endFrame: 30,
        outputStartFrame: 0,
        sourceStartSample: 0,
        sampleCount: 48_000,
      },
    ]);
  });

  it('returns an empty plan for no segments', () => {
    expect(frameSpans([], grid)).toEqual({ spans: [], frameCount: 0, sampleCount: 0 });
  });
});
