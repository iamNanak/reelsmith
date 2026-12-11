import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { cropExpr, shiftCropPath } from './crop-path.js';
import { centreFillPath, fillLayout, type Fill } from './fill-frame.js';
import { sourceFramesCommand, type SourceFramesSpec } from './frame-mode.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { windowPlan } from './frame-window.js';
import type { VideoFacts } from './probe-facts.js';

/* sourceFramesCommand with a draft window: per-input seeks and the blur-fill path. */

const size = canvasSize('9:16');
const video: VideoFacts = {
  codec: 'vp9',
  width: 1280,
  height: 720,
  displayWidth: 1280,
  displayHeight: 720,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  colorSpace: 'bt709',
};

const graphOf = (args: readonly string[]): string =>
  args[args.indexOf('-filter_complex') + 1] ?? '';

describe('sourceFramesCommand with a window: each input seeks on its own', () => {
  const rate = { num: 30, den: 1 };
  const longPlan: FrameSpanPlan = {
    spans: [
      { startFrame: 0, endFrame: 600, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 0 },
    ],
    frameCount: 600,
    sampleCount: 0,
  };
  const seekOf = (args: readonly string[], path: string): string | undefined =>
    args[args.indexOf(path) - 4];
  const command = (window: Partial<NonNullable<SourceFramesSpec['window']>>, only: number[]) =>
    sourceFramesCommand({
      sourcePath: '/c.mov',
      video,
      plan: longPlan,
      rate,
      size,
      holdFrames: 12,
      mask: { path: '/w/person-mask.mkv', padFrames: 12 },
      window: {
        frame: windowPlan(longPlan, { only, rate, offset: 0 }),
        offset: 0,
        maskOffset: 0,
        ...window,
      },
    }).args;

  it('seeks the mask by its own offset, not the video one', () => {
    // The clip's video starts 30 grid frames (1 s) after the mask: the mask must seek 1 s
    // earlier, or its frames for the window would be skipped (more than the 0.5 s pre-roll).
    const args = command({ offset: 30, maskOffset: 0 }, [300, 302]);
    expect(seekOf(args, '/c.mov')).toBe((330 / 30 - 0.5).toFixed(6));
    expect(seekOf(args, '/w/person-mask.mkv')).toBe((300 / 30 - 0.5).toFixed(6));
    expect(graphOf(args)).toContain('between(pts\\,330\\,332)');
    expect(graphOf(args)).toContain('between(pts\\,300\\,302)');
  });

  it('a window in the held tail still decodes the last frames of each input', () => {
    const args = command({ videoFrames: 590, maskFrames: 588 }, [595, 597]);
    expect(seekOf(args, '/c.mov')).toBe((589 / 30 - 0.5).toFixed(6));
    expect(seekOf(args, '/w/person-mask.mkv')).toBe((587 / 30 - 0.5).toFixed(6));
  });
});

describe('sourceFramesCommand with a window on a barred (blur-filled) clip', () => {
  const rate = { num: 30, den: 1 };
  const display = { width: 1080, height: 1920 };
  const layout = fillLayout(display, { x: 0, y: 656, width: 1080, height: 608 }, size);
  const centre = centreFillPath(layout);
  const fill: Fill = {
    layout,
    path: { ...centre, moves: [{ startFrame: 270, frames: 30, dx: 120, dy: 0 }] },
  };
  const tall = { ...video, width: 1080, height: 1920, displayWidth: 1080, displayHeight: 1920 };
  const fillPlan: FrameSpanPlan = {
    spans: [
      { startFrame: 0, endFrame: 600, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 0 },
    ],
    frameCount: 600,
    sampleCount: 0,
  };
  const only = [280, 282, 284];
  const { args } = sourceFramesCommand({
    sourcePath: '/c.mov',
    video: tall,
    plan: fillPlan,
    rate,
    size,
    mask: { path: '/w/person-mask.mkv', padFrames: 0 },
    fill,
    window: { frame: windowPlan(fillPlan, { only, rate, offset: 0 }), offset: 0, maskOffset: 0 },
  });

  it('crops the picture and the mask along the fill path shifted to the window start', () => {
    const graph = graphOf(args);
    const shifted = cropExpr(shiftCropPath(fill.path, 280), 'x').replaceAll(',', '\\,');
    const unshifted = cropExpr(fill.path, 'x').replaceAll(',', '\\,');
    expect(shifted).toContain('(n+10)');
    expect(graph.split(shifted)).toHaveLength(3); // the video chain and the mask chain
    expect(graph).not.toContain(unshifted);
  });
});
