import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { VideoFacts } from './probe-facts.js';
import { buildVideoChain, sourceColourOf } from './video-chain.js';

const ntsc = { num: 30000, den: 1001 };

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
      pixelFormat: 'yuv420p',
    });
    expect(result.warnings).toEqual(['HDR_APPROXIMATE']);
    expect(graph.build()).toMatch(/setpts=[^,]+,format=yuv420p10le,colorspace=.*,scale=/);
  });

  it('can output RGBA for the render pipeline', () => {
    const graph = new FilterGraphBuilder();
    buildVideoChain(graph, { input: '0:v:0', plan, rate: ntsc, video, pixelFormat: 'rgba' });
    expect(graph.build()).toMatch(/format=rgba\[video0\]$/);
  });
});
