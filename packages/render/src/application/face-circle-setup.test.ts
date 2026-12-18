import type { Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../domain/geometry.js';
import { defaultTheme } from '../domain/visual-themes.js';
import { faceCircleContext, faceCircleWindows } from './face-circle-setup.js';
import type { PassContext } from './passes/layer-pass.js';
import type { ScheduledVisual } from './visual-setup.js';

const TALL = { width: 1080, height: 1920 };
/** faceCircleGeometry(1080×1920): d = 410, bottom at 1766. */
const CIRCLE = { x: 335, y: 1356, width: 410, height: 410 };

function scheduled(layout: Visual['layout'], faceBox?: Rect): ScheduledVisual {
  const visual: Visual = {
    id: layout,
    template: 'steps-list',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: {},
    theme: 'style-default',
  };
  const window = { startMs: 1000, endMs: 3000 };
  return {
    visual,
    theme: defaultTheme(),
    window,
    words: [],
    exitByMs: 2500,
    ...(faceBox === undefined ? {} : { faceBox }),
  };
}

describe('faceCircleWindows', () => {
  it('puts a 2.4× face-height square round the face, its window cut at the exit', () => {
    const face = { x: 440, y: 300, width: 200, height: 250 };
    const out = faceCircleWindows([scheduled('face-circle', face)], TALL, undefined);
    expect(out.issues).toEqual([]);
    expect(out.windows).toEqual([
      {
        range: { startMs: 1000, endMs: 2500 },
        circle: CIRCLE,
        boardBottom: 1106,
        crop: { x: 240, y: 150, width: 600, height: 600 },
      },
    ]);
  });

  it('keeps the crop inside the frame at its edge', () => {
    const face = { x: 900, y: 20, width: 150, height: 200 };
    const [win] = faceCircleWindows([scheduled('face-circle', face)], TALL, 1500).windows;
    expect(win?.crop).toEqual({ x: 600, y: 0, width: 480, height: 480 });
  });

  it('shrinks a crop larger than the frame', () => {
    const face = { x: 0, y: 500, width: 800, height: 1000 };
    const [win] = faceCircleWindows([scheduled('face-circle', face)], TALL, undefined).windows;
    expect(win?.crop).toEqual({ x: 0, y: 560, width: 1080, height: 1080 });
  });

  it('without a face shows the upper middle of the frame, with one warning', () => {
    const items = [scheduled('face-circle'), scheduled('face-circle')];
    const out = faceCircleWindows(items, TALL, undefined);
    expect(out.windows.map((w) => w.crop)).toEqual([
      { x: 216, y: 444, width: 648, height: 648 },
      { x: 216, y: 444, width: 648, height: 648 },
    ]);
    expect(out.issues.map((i) => [i.code, i.severity])).toEqual([
      ['FACE_CIRCLE_FACE_UNKNOWN', 'warning'],
    ]);
    expect(out.issues[0]?.message).toContain('the circle shows the upper middle of the frame');
  });

  it('gives a wide canvas no windows and one warning', () => {
    const out = faceCircleWindows([scheduled('face-circle')], { width: 1920, height: 1080 }, 900);
    expect(out.windows).toEqual([]);
    expect(out.issues.map((i) => [i.code, i.hint])).toEqual([
      ['FACE_CIRCLE_CANVAS_FALLBACK', 'face-circle works on 9:16 and 4:5'],
    ]);
  });

  it('gives no windows and a FACE_CIRCLE_FALLBACK warning when the captions start less than a gap below the board', () => {
    // boardBottom 1106 + the 97 px caption gap: captions must start at y 1203 or lower.
    const out = faceCircleWindows([scheduled('face-circle'), scheduled('face-circle')], TALL, 1180);
    expect(out.windows).toEqual([]);
    expect(out.issues.map((i) => [i.code, i.severity, i.path])).toEqual([
      ['FACE_CIRCLE_FALLBACK', 'warning', 'visuals'],
    ]);
    expect(out.issues[0]?.message).toBe(
      'Captions on this canvas start at y 1180, above y 1203 (a caption gap under the board), so 2 face-circle visuals are drawn full-screen.',
    );
    expect(out.issues[0]?.hint).toContain('captions.tweaks.sizePx');
    expect(faceCircleWindows([scheduled('face-circle')], TALL, 1202).windows).toEqual([]);
    const edge = faceCircleWindows([scheduled('face-circle')], TALL, 1203);
    expect(edge.windows).toHaveLength(1);
    expect(edge.issues.map((i) => i.code)).toEqual(['FACE_CIRCLE_FACE_UNKNOWN']);
  });

  it('ignores every other layout', () => {
    expect(faceCircleWindows([scheduled('split')], TALL, undefined)).toEqual({
      windows: [],
      issues: [],
    });
  });
});

describe('faceCircleContext', () => {
  const crop = { x: 240, y: 150, width: 600, height: 600 };
  const windows = [
    { range: { startMs: 1000, endMs: 2500 }, circle: CIRCLE, boardBottom: 1106, crop },
  ];
  const ctx = (atMs: number, extra: Partial<PassContext> = {}): PassContext => ({
    index: 0,
    atMs,
    view: undefined,
    marks: { drawnUnderSpeaker: false },
    ...extra,
  });

  it('adds the circle and its source while a window is on, else leaves the context as it is', () => {
    expect(faceCircleContext(windows, TALL, ctx(1000)).faceCircle).toEqual({
      circle: CIRCLE,
      src: crop,
      boardBottom: 1106,
    });
    const before = ctx(999);
    expect(faceCircleContext(windows, TALL, before)).toBe(before);
    expect('faceCircle' in faceCircleContext(windows, TALL, ctx(2500))).toBe(false);
  });

  it('maps the crop through the camera view', () => {
    const view = { x: 100, y: 200, width: 540, height: 960 };
    expect(faceCircleContext(windows, TALL, ctx(1500, { view })).faceCircle?.src).toEqual({
      x: 220,
      y: 275,
      width: 300,
      height: 300,
    });
  });

  it('keeps the source inside the frame when the view and the crop both reach its far edge', () => {
    // Unclamped, x + width comes out as 1080.0000000000002 here (float rounding).
    const scale = 1.8320000000000027;
    const view = {
      x: 1080 - 1080 / scale,
      y: 1920 - 1920 / scale,
      width: 1080 / scale,
      height: 1920 / scale,
    };
    const edge = { x: 1080 - 291, y: 1920 - 291, width: 291, height: 291 };
    const wins = [
      { range: { startMs: 1000, endMs: 2500 }, circle: CIRCLE, boardBottom: 1106, crop: edge },
    ];
    const src = faceCircleContext(wins, TALL, ctx(1500, { view })).faceCircle?.src;
    if (src === undefined) throw new Error('no circle');
    expect(src.x + src.width).toBeLessThanOrEqual(1080);
    expect(src.y + src.height).toBeLessThanOrEqual(1920);
    expect(src.x).toBeCloseTo(view.x + 789 / scale, 2);
    expect(src.width).toBeCloseTo(291 / scale, 2);
  });

  it('gives way to a split', () => {
    const split = ctx(1500, { split: { srcY: 0, destY: 0, height: 10 } });
    expect(faceCircleContext(windows, TALL, split)).toBe(split);
  });
});
