import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import type { CropPath } from './crop-path.js';
import { sourceFramesCommand } from './frame-mode.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { VideoFacts } from './probe-facts.js';

const video: VideoFacts = {
  codec: 'vp9',
  width: 640,
  height: 360,
  displayWidth: 640,
  displayHeight: 360,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  colorSpace: 'bt709',
};

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
  ],
  frameCount: 30,
  sampleCount: 48_000,
};

const reframe: CropPath = {
  scaled: { width: 3414, height: 1920 },
  start: { x: 920, y: 0 },
  moves: [{ startFrame: 10, frames: 15, dx: -248, dy: 0 }],
};

/** The crop text as it appears in the graph: commas escaped for the graph level. */
const CROP =
  'crop=w=1080:h=1920:x=2*floor((920+(-248)*clip((n-10)/15\\,0\\,1)*clip((n-10)/15\\,0\\,1)' +
  '*(3-2*clip((n-10)/15\\,0\\,1)))/2):y=0';

describe('sourceFramesCommand with auto-reframe', () => {
  const { args } = sourceFramesCommand({
    sourcePath: '/c.webm',
    video,
    plan,
    rate: { num: 30, den: 1 },
    size: canvasSize('9:16'),
    mask: { path: '/w/person-mask.mkv', padFrames: 0 },
    reframe,
  });
  const graph = args[args.indexOf('-filter_complex') + 1] ?? '';

  it('crops the video along the path', () => {
    expect(graph).toContain(
      '[0:v:0]fps=fps=30/1,select=between(n\\,0\\,29),setpts=N*1/30/TB,' +
        `scale=w=3414:h=1920:flags=lanczos,${CROP},setsar=1,format=rgba[video0]`,
    );
  });

  it('crops the mask with the very same expression, so the cut-out stays aligned', () => {
    expect(graph).toContain(
      '[1:v:0]format=gray,fps=fps=30/1,select=between(n\\,0\\,29),setpts=N*1/30/TB,' +
        `scale=w=640:h=360,scale=w=3414:h=1920:flags=lanczos,${CROP},setsar=1,format=gray[mask1]`,
    );
    expect(graph.split(CROP)).toHaveLength(3);
  });
});
