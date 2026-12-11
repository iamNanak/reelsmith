import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { VideoFacts } from './probe-facts.js';
import { buildVideoChain, sourceColourOf } from './video-chain.js';

const ntsc = { num: 30000, den: 1001 };
const size = canvasSize('9:16');

const video: VideoFacts = {
  codec: 'vp9',
  width: 1920,
  height: 1080,
  displayWidth: 1920,
  displayHeight: 1080,
  rotation: 0,
  pixFmt: 'yuv420p',
  bitDepth: 8,
  colorSpace: 'bt709',
};

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 60, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 0 },
    { startFrame: 90, endFrame: 150, outputStartFrame: 60, sourceStartSample: 0, sampleCount: 0 },
  ],
  frameCount: 120,
  sampleCount: 0,
};

describe('sourceColourOf', () => {
  it('maps ffprobe transfer names to SDR/HLG/PQ', () => {
    expect(sourceColourOf(video).transfer).toBe('sdr');
    expect(sourceColourOf({ ...video, colorTransfer: 'arib-std-b67' }).transfer).toBe('hlg');
    expect(sourceColourOf({ ...video, colorTransfer: 'smpte2084' }).transfer).toBe('pq');
  });
});

describe('buildVideoChain', () => {
  it('snaps to the frame grid, keeps the spans, retimes, fits and outputs yuv420p', () => {
    const graph = new FilterGraphBuilder();
    const result = buildVideoChain(graph, {
      input: '0:v:0',
      plan,
      rate: ntsc,
      video,
      size,
      pixelFormat: 'yuv420p',
    });
    expect(result).toEqual({ label: 'video0', warnings: [] });
    expect(graph.build()).toBe(
      '[0:v:0]fps=fps=30000/1001,select=between(n\\,0\\,59)+between(n\\,90\\,149),' +
        'setpts=N*1001/30000/TB,scale=w=3414:h=1920:flags=lanczos,' +
        'crop=w=1080:h=1920:x=1167:y=0,setsar=1,format=yuv420p[video0]',
    );
  });

  it('converts colour before scaling and passes on HDR warnings', () => {
    const graph = new FilterGraphBuilder();
    const result = buildVideoChain(graph, {
      input: '0:v:0',
      plan,
      rate: ntsc,
      video: { ...video, colorTransfer: 'arib-std-b67', bitDepth: 10, colorSpace: 'bt2020nc' },
      size,
      pixelFormat: 'yuv420p',
    });
    expect(result.warnings).toEqual(['HDR_APPROXIMATE']);
    expect(graph.build()).toMatch(/setpts=[^,]+,format=yuv420p10le,colorspace=.*,scale=/);
  });

  it('can output RGBA for the render pipeline', () => {
    const graph = new FilterGraphBuilder();
    buildVideoChain(graph, { input: '0:v:0', plan, rate: ntsc, video, size, pixelFormat: 'rgba' });
    expect(graph.build()).toMatch(/format=rgba\[video0\]$/);
  });

  it.each([
    ['16:9', 'scale=w=1920:h=1080:flags=lanczos,crop=w=1920:h=1080:x=0:y=0'],
    ['1:1', 'scale=w=1920:h=1080:flags=lanczos,crop=w=1080:h=1080:x=420:y=0'],
    ['4:5', 'scale=w=2400:h=1350:flags=lanczos,crop=w=1080:h=1350:x=660:y=0'],
    ['4:3', 'scale=w=1920:h=1080:flags=lanczos,crop=w=1440:h=1080:x=240:y=0'],
  ] as const)('cover-fits a 16:9 clip to the %s canvas', (canvas, fit) => {
    const graph = new FilterGraphBuilder();
    const spec = { input: '0:v:0', plan, rate: ntsc, video, size: canvasSize(canvas) };
    buildVideoChain(graph, { ...spec, pixelFormat: 'yuv420p' });
    expect(graph.build()).toContain(`${fit},setsar=1,format=yuv420p[video0]`);
  });

  it('grades in RGB after the cover fit, then returns to BT.709 4:2:0', () => {
    const graph = new FilterGraphBuilder();
    const result = buildVideoChain(graph, {
      input: '0:v:0',
      plan,
      rate: ntsc,
      video,
      size,
      pixelFormat: 'yuv420p',
      grade: { lutPath: '/a/warm.cube', strength: 1 },
    });
    expect(result.label).toBe('video2');
    expect(graph.build()).toMatch(
      /crop=w=1080:h=1920:x=1167:y=0,setsar=1,scale=in_color_matrix=bt709,format=gbrp\[rgb0\];/,
    );
    expect(graph.build()).toMatch(
      /\[graded1\]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p\[video2\]$/,
    );
  });

  it('a strength-0 grade leaves the chain exactly as ungraded', () => {
    const spec = { input: '0:v:0', plan, rate: ntsc, video, size, pixelFormat: 'rgba' as const };
    const plain = new FilterGraphBuilder();
    buildVideoChain(plain, spec);
    const zero = new FilterGraphBuilder();
    buildVideoChain(zero, { ...spec, grade: { lutPath: '/a/warm.cube', strength: 0 } });
    expect(zero.build()).toBe(plain.build());
  });

  it('runs the auto colour correction in RGB before the grade', () => {
    const spec = { input: '0:v:0', plan, rate: ntsc, video, size, pixelFormat: 'rgba' as const };
    const correction = {
      gains: [0.95, 1.04, 1.04],
      saturation: 1,
      exposureEv: 0,
      contrast: 1,
    } as const;
    const corrected = new FilterGraphBuilder();
    buildVideoChain(corrected, { ...spec, correction });
    expect(corrected.build()).toMatch(
      /format=gbrp,colorchannelmixer=rr=0\.95:[^[]*\[rgb0\];\[rgb0\]format=rgba\[video1\]$/,
    );
    const graded = new FilterGraphBuilder();
    buildVideoChain(graded, {
      ...spec,
      correction,
      grade: { lutPath: '/a/warm.cube', strength: 1 },
    });
    expect(graded.build()).toMatch(/colorchannelmixer=[^[]*\[rgb0\];\[rgb0\]lut3d=/);
  });

  it('a neutral correction leaves the chain exactly as it was', () => {
    const spec = { input: '0:v:0', plan, rate: ntsc, video, size, pixelFormat: 'rgba' as const };
    const plain = new FilterGraphBuilder();
    buildVideoChain(plain, spec);
    const neutral = new FilterGraphBuilder();
    const correction = { gains: [1, 1, 1], saturation: 1, exposureEv: 0, contrast: 1 } as const;
    buildVideoChain(neutral, { ...spec, correction });
    expect(neutral.build()).toBe(plain.build());
  });
});
