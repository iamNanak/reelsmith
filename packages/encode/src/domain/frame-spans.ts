import type { FrameRate, TimelineSegment } from '@reelsmith/schema';
import { frameToSample, msToFrame } from './rational.js';

/** One kept stretch of the source, snapped to the frame grid. */
export interface FrameSpan {
  /** First source frame kept (inclusive). */
  readonly startFrame: number;
  /** Source frame after the last one kept (exclusive). */
  readonly endFrame: number;
  /** Where the span starts in the output, in frames. */
  readonly outputStartFrame: number;
  /** Source audio sample at startFrame. */
  readonly sourceStartSample: number;
  /** Audio samples this span contributes to the output. */
  readonly sampleCount: number;
}

export interface FrameSpanPlan {
  readonly spans: readonly FrameSpan[];
  readonly frameCount: number;
  readonly sampleCount: number;
}

export interface MediaGrid {
  readonly rate: FrameRate;
  readonly sampleRate: number;
}

/**
 * Turns the timeline's kept segments into frame-exact spans for video AND audio.
 *
 * Video keeps whole frames. Audio starts each span at the sample of its absolute source
 * frame, and takes its LENGTH from the output grid (sample of output end minus sample of
 * output start). The lengths therefore telescope: the total equals the sample of the last
 * output frame, so 40 cuts still give at most 0.5 sample of total error, never 40.
 */
export function frameSpans(segments: readonly TimelineSegment[], grid: MediaGrid): FrameSpanPlan {
  const spans: FrameSpan[] = [];
  let outputFrame = 0;
  for (const segment of segments) {
    const startFrame = msToFrame(segment.sourceStartMs, grid.rate);
    const endFrame = msToFrame(segment.sourceEndMs, grid.rate);
    if (endFrame <= startFrame) continue;
    const nextOutput = outputFrame + endFrame - startFrame;
    spans.push({
      startFrame,
      endFrame,
      outputStartFrame: outputFrame,
      sourceStartSample: frameToSample(startFrame, grid.rate, grid.sampleRate),
      sampleCount:
        frameToSample(nextOutput, grid.rate, grid.sampleRate) -
        frameToSample(outputFrame, grid.rate, grid.sampleRate),
    });
    outputFrame = nextOutput;
  }
  return {
    spans,
    frameCount: outputFrame,
    sampleCount: frameToSample(outputFrame, grid.rate, grid.sampleRate),
  };
}
