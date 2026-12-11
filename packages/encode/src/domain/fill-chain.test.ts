import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barSampleArgs, barSampleSize, grayFrames } from './bar-sample.js';
import { buildFillChain, fillMaskFilters } from './fill-chain.js';
import { centreFillPath, fillLayout, houseLayout, type Fill } from './fill-frame.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';

const CANVAS = canvasSize('9:16');
const DISPLAY = { width: 1080, height: 1920 };
const layout = fillLayout(DISPLAY, { x: 0, y: 656, width: 1080, height: 608 }, CANVAS);
const fill: Fill = { layout, path: centreFillPath(layout) };

describe('buildFillChain', () => {
  it('cuts the band once, then overlays the sharp picture on the blurred backdrop', () => {
    const graph = new FilterGraphBuilder();
    const out = buildFillChain(graph, {
      input: '0:v:0',
      head: [filter('fps', { fps: '30/1' })],
      fill,
      canvas: CANVAS,
    });
    expect(out).toBe('fill4');
    expect(graph.build().split(';')).toEqual([
      '[0:v:0]fps=fps=30/1,scale=w=1080:h=1920,crop=w=1080:h=608:x=0:y=656,split=2[fill_front0][fill_back1]',
      '[fill_front0]scale=w=2160:h=1216:flags=lanczos,crop=w=1080:h=1216:x=540:y=0,setsar=1[fill_picture2]',
      '[fill_back1]scale=w=426:h=240,crop=w=136:h=240:x=145:y=0,gblur=sigma=4,lutyuv=y=val*0.7,scale=w=1080:h=1920:flags=bicubic,setsar=1[fill_backdrop3]',
      '[fill_backdrop3][fill_picture2]overlay=x=0:y=352[fill4]',
    ]);
  });
});

describe('buildFillChain on white', () => {
  it('pads the sharp picture with white: no blurred copy, no split', () => {
    const house = houseLayout(DISPLAY, { x: 0, y: 656, width: 1080, height: 608 }, CANVAS);
    const graph = new FilterGraphBuilder();
    const out = buildFillChain(graph, {
      input: '0:v:0',
      head: [],
      fill: { layout: house, path: centreFillPath(house), backdrop: 'white' },
      canvas: CANVAS,
    });
    expect(out).toBe('fill0');
    expect(graph.build()).toBe(
      '[0:v:0]scale=w=1080:h=1920,crop=w=1080:h=608:x=0:y=656,scale=w=1440:h=810:flags=lanczos,crop=w=1080:h=810:x=180:y=0,setsar=1,pad=w=1080:h=1920:x=0:y=554:color=white[fill0]',
    );
  });
});

describe('fillMaskFilters', () => {
  it('gives the mask the picture cut and fit, padded with 0 to the canvas', () => {
    expect(fillMaskFilters(fill, CANVAS)).toEqual([
      filter('crop', { w: 1080, h: 608, x: 0, y: 656 }),
      filter('scale', { w: 2160, h: 1216, flags: 'lanczos' }),
      filter('crop', { w: 1080, h: 1216, x: '540', y: '0' }),
      filter('setsar', ['1']),
      filter('pad', { w: 1080, h: 1920, x: 0, y: 352, color: 'black' }),
    ]);
  });
});

describe('bar samples', () => {
  it('samples 12 small gray keyframes spread over the clip', () => {
    const args = barSampleArgs({ sourcePath: '/c.mp4', display: DISPLAY, durationMs: 30_000 });
    expect(args).toContain('nokey');
    expect(args[args.indexOf('-filter_complex') + 1]).toBe(
      '[0:v:0]fps=fps=0.4,scale=w=270:h=480,format=gray[bars]',
    );
    expect(args.slice(-7)).toEqual([
      '-frames:v',
      '12',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      'pipe:1',
    ]);
  });

  it('never upscales a small source and keeps sizes even', () => {
    expect(barSampleSize({ width: 320, height: 181 })).toEqual({ width: 320, height: 182 });
  });

  it('cuts stdout into whole frames and drops a cut-off tail', () => {
    const size = { width: 2, height: 2 };
    expect(grayFrames(new Uint8Array(9), size)).toHaveLength(2);
  });
});
