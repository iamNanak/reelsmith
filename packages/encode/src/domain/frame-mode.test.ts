import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { rgbaFrameBytes } from './canvas.js';
import { reelEncoderCommand, sourceFramesCommand, type SourceFramesSpec } from './frame-mode.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { windowPlan } from './frame-window.js';
import { cropExpr, shiftCropPath } from './crop-path.js';
import type { VideoFacts } from './probe-facts.js';

const ntsc = { num: 30000, den: 1001 };
const mac = { video: 'h264_videotoolbox', audio: 'aac_at' } as const;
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

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 60, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 96_096 },
  ],
  frameCount: 60,
  sampleCount: 96_096,
};

const graphOf = (args: readonly string[]): string =>
  args[args.indexOf('-filter_complex') + 1] ?? '';

describe('sourceFramesCommand', () => {
  it('writes raw 1080×1920 RGBA of the kept frames to stdout', () => {
    const { args, warnings } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size,
    });
    expect(warnings).toEqual([]);
    expect(args.slice(-5)).toEqual(['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
    expect(args).toContain('-an');
    expect(graphOf(args)).toMatch(/crop=w=1080:h=1920.*format=rgba\[video0\]$/);
    expect(rgbaFrameBytes(size)).toBe(8_294_400);
  });

  it('cuts and fits the mask exactly like the video, then merges it into alpha', () => {
    const { args } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size,
      mask: { path: '/w/person-mask.mkv', padFrames: 0 },
    });
    expect(args).toEqual(expect.arrayContaining(['-i', '/w/person-mask.mkv']));
    const graph = graphOf(args);
    const select = 'select=between(n\\,0\\,59)';
    expect(graph.split(select)).toHaveLength(3); // same select in both chains
    expect(graph).toContain('[1:v:0]format=gray,fps=fps=30000/1001');
    expect(graph).not.toContain('tpad');
    expect(graph).toContain('scale=w=1280:h=720,scale=w=3414:h=1920');
    expect(graph).toMatch(/\[video0\]\[mask1\]alphamerge\[frames2\]$/);
    expect(args).toContain('[frames2]');
  });

  it('pads a short mask with opaque frames before the frame grid', () => {
    const { args } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size,
      mask: { path: '/w/person-mask.mkv', padFrames: 12 },
    });
    expect(graphOf(args)).toContain(
      '[1:v:0]format=gray,tpad=stop_mode=add:stop=12:color=white,fps=fps=30000/1001',
    );
  });

  it('holds the last video frame (tpad clone) after the grid when the video ends early', () => {
    const { args } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size,
      holdFrames: 32,
      mask: { path: '/w/person-mask.mkv', padFrames: 0 },
    });
    const graph = graphOf(args);
    expect(graph).toContain(
      '[0:v:0]fps=fps=30000/1001,tpad=stop_mode=clone:stop=32,select=between(n\\,0\\,59)',
    );
    // Only the video is held; the mask keeps its own (white) padding rule.
    expect(graph.split('tpad')).toHaveLength(2);
  });

  it('holds the tail on a non-default canvas and on the graded path too', () => {
    const { args } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size: canvasSize('16:9'),
      holdFrames: 7,
      grade: { lutPath: '/a/warm.cube', strength: 0.5 },
    });
    const graph = graphOf(args);
    expect(graph).toContain('[0:v:0]fps=fps=30000/1001,tpad=stop_mode=clone:stop=7,select=');
    expect(graph).toContain('lut3d');
    expect(graph).toMatch(/w=1920:h=1080/);
  });

  it('adds no tpad when no hold is needed', () => {
    const plain = sourceFramesCommand({ sourcePath: '/c.webm', video, plan, rate: ntsc, size });
    const zero = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size,
      holdFrames: 0,
    });
    expect(graphOf(zero.args)).toBe(graphOf(plain.args));
    expect(graphOf(plain.args)).not.toContain('tpad');
  });

  it('passes the HDR warning on', () => {
    const hdr: VideoFacts = { ...video, colorTransfer: 'arib-std-b67', bitDepth: 10 };
    const command = sourceFramesCommand({
      sourcePath: '/c.mov',
      video: hdr,
      plan,
      rate: ntsc,
      size,
    });
    expect(command.warnings).toEqual(['HDR_APPROXIMATE']);
  });
});

const fullSpec: SourceFramesSpec = {
  sourcePath: '/c.mov',
  video,
  plan,
  rate: ntsc,
  size,
  mask: { path: '/w/person-mask.mkv', padFrames: 3 },
  reframe: {
    scaled: { width: 3414, height: 1920 },
    start: { x: 920, y: 0 },
    moves: [{ startFrame: 20, frames: 15, dx: 248, dy: 0 }],
  },
  grade: {
    lutPath: '/l/warm.cube',
    strength: 0.5,
    ranges: [
      {
        lutPath: '/l/c.cube',
        strength: 0.8,
        fadeInFrom: 5,
        fullFrom: 10,
        fullTo: 40,
        endBefore: 50,
      },
    ],
  },
  holdFrames: 2,
};

describe('sourceFramesCommand without a window', () => {
  it('no window: args unchanged', () => {
    expect(sourceFramesCommand(fullSpec).args).toMatchSnapshot();
  });
});

describe('sourceFramesCommand with a window', () => {
  const rate = { num: 30, den: 1 };
  const cutPlan: FrameSpanPlan = {
    spans: [
      { startFrame: 0, endFrame: 300, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 0 },
      {
        startFrame: 400,
        endFrame: 700,
        outputStartFrame: 300,
        sourceStartSample: 0,
        sampleCount: 0,
      },
    ],
    frameCount: 600,
    sampleCount: 0,
  };
  const only = Array.from({ length: 20 }, (_, k) => 280 + 2 * k);
  const reframe = {
    scaled: { width: 3414, height: 1920 },
    start: { x: 920, y: 0 },
    moves: [{ startFrame: 270, frames: 30, dx: 248, dy: 0 }],
  };
  const { args } = sourceFramesCommand({
    sourcePath: '/c.mov',
    video,
    plan: cutPlan,
    rate,
    size,
    mask: { path: '/w/person-mask.mkv', padFrames: 0 },
    reframe,
    window: { frame: windowPlan(cutPlan, { only, rate, offset: 0 }), offset: 0, maskOffset: 0 },
  });
  const seek = ['-ss', '8.833333', '-copyts', '-start_at_zero', '-i'];

  it('seeks both inputs with copyts', () => {
    const source = args.indexOf('/c.mov');
    const mask = args.indexOf('/w/person-mask.mkv');
    expect(args.slice(source - 5, source + 1)).toEqual([...seek, '/c.mov']);
    expect(args.slice(mask - 5, mask + 1)).toEqual([...seek, '/w/person-mask.mkv']);
  });

  it('delivers only the chosen frames from the last chain', () => {
    const graph = graphOf(args);
    const last = graph.split(';').at(-1);
    expect(last).toBe(
      '[frames2]select=between(n\\,0\\,38)*not(mod(n-0\\,2)),setpts=N*1/30/TB[delivered3]',
    );
    expect(args).toContain('[delivered3]');
  });

  it('crops along the path shifted to the window start', () => {
    const graph = graphOf(args);
    const shifted = cropExpr(shiftCropPath(reframe, 280), 'x').replaceAll(',', '\\,');
    expect(graph.split(shifted)).toHaveLength(3); // video and mask
    expect(graph).toContain('(n+10)');
  });
});

describe('reelEncoderCommand', () => {
  const args = reelEncoderCommand({
    audio: { sourcePath: '/c.webm', sourceHasAudio: true, plan, sourceInput: 1 },
    rate: ntsc,
    size,
    loudness: { inputI: -20, inputTp: -10, inputLra: 4, inputThresh: -30, targetOffset: 0 },
    partPath: '/out/reel.mp4.part',
    encoders: mac,
  });

  it('reads RGBA frames from stdin at the exact rate, then the clip for audio', () => {
    const at = args.indexOf('pipe:0');
    expect(args.slice(at - 9, at + 3)).toEqual([
      ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1080x1920', '-framerate', '30000/1001'],
      ...['-i', 'pipe:0', '-i', '/c.webm'],
    ]);
  });

  it('converts RGBA to BT.709 limited-range 4:2:0 and takes audio from input 1', () => {
    const graph = graphOf(args);
    expect(graph).toContain(
      '[0:v:0]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[reel_video]',
    );
    expect(graph).toContain('[1:a:0]aresample=48000');
    expect(graph).toContain('loudnorm=I=-14');
    expect(args.at(-1)).toBe('/out/reel.mp4.part');
    expect(args).toContain('h264_videotoolbox');
  });
});

describe('frame mode on other canvases', () => {
  it('streams 1:1 frames and grades the footage before alphamerge', () => {
    const { args } = sourceFramesCommand({
      sourcePath: '/c.webm',
      video,
      plan,
      rate: ntsc,
      size: canvasSize('1:1'),
      mask: { path: '/w/person-mask.mkv', padFrames: 0 },
      grade: { lutPath: '/a/warm.cube', strength: 0.5 },
    });
    const graph = graphOf(args);
    expect(graph.match(/crop=w=1080:h=1080/g)).toHaveLength(2); // video and mask
    expect(graph).toContain('blend=all_mode=normal:all_opacity=0.5');
    expect(graph).toMatch(/format=rgba\[video\d+\];.*alphamerge\[frames\d+\]$/);
  });

  it('reads 16:9 RGBA frames from stdin', () => {
    const wide = reelEncoderCommand({
      audio: { sourcePath: '/c.webm', sourceHasAudio: true, plan, sourceInput: 1 },
      rate: ntsc,
      size: canvasSize('16:9'),
      loudness: { inputI: -20, inputTp: -10, inputLra: 4, inputThresh: -30, targetOffset: 0 },
      partPath: '/out/reel.mp4.part',
      encoders: mac,
    });
    expect(wide.slice(wide.indexOf('-s'), wide.indexOf('-s') + 2)).toEqual(['-s', '1920x1080']);
  });
});
