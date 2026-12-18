import { parseEditPlan, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { faceCircleFallbackIssues, faceCircleFullScreen } from './face-circle-fallback.js';

function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const visual = (id: string, layout: string, startWord = 4) => ({
  id,
  template: 'steps-list',
  anchor: { startWord, endWord: startWord + 2 },
  layout,
  data: {},
});

const box = (y: number) => ({ x: 100, y, width: 880, height: 300 });
const boxes = (entries: [Canvas, number][]) => new Map(entries.map(([c, y]) => [c, box(y)]));

describe('faceCircleFullScreen', () => {
  const both = plan({
    canvases: ['9:16', '4:5'],
    visuals: [visual('top', 'face-circle'), visual('plate', 'lower-plate', 10)],
  });

  it('is empty when every canvas keeps the circle (the 9:16 limit is y 1203)', () => {
    expect(faceCircleFullScreen(both, { bands: boxes([['9:16', 1203]]) })).toEqual(new Set());
    expect(faceCircleFullScreen(both, { bands: new Map() })).toEqual(new Set());
  });

  it('holds a face-circle whose captions start above the limit on some canvas', () => {
    expect(faceCircleFullScreen(both, { bands: boxes([['9:16', 1202]]) })).toEqual(new Set([0]));
  });

  it('checks only the canvases given', () => {
    const bands = boxes([['9:16', 1202]]);
    expect(faceCircleFullScreen(both, { bands, canvases: ['4:5'] })).toEqual(new Set());
  });

  it('holds a face-circle on a canvas with no room for the layout', () => {
    const wide = plan({ canvases: ['9:16', '1:1'], visuals: [visual('top', 'face-circle')] });
    expect(faceCircleFullScreen(wide, { bands: new Map() })).toEqual(new Set([0]));
  });
});

describe('faceCircleFallbackIssues', () => {
  it('gives none without a face-circle, without captions, or with low captions', () => {
    const plain = plan({ visuals: [visual('a', 'full-screen')] });
    expect(faceCircleFallbackIssues(plain, boxes([['9:16', 900]]))).toEqual([]);
    const circle = plan({ visuals: [visual('a', 'face-circle')] });
    expect(faceCircleFallbackIssues(circle, new Map())).toEqual([]);
    expect(faceCircleFallbackIssues(circle, boxes([['9:16', 1240]]))).toEqual([]);
  });

  it('leaves a canvas with no room to render (FACE_CIRCLE_CANVAS_FALLBACK)', () => {
    const wide = plan({ canvases: ['16:9'], visuals: [visual('a', 'face-circle')] });
    expect(faceCircleFallbackIssues(wide, boxes([['16:9', 100]]))).toEqual([]);
  });

  it('names the canvas, the caption top, the limit, the cause and the visuals', () => {
    const translation = { lang: 'es', segments: [{ startWord: 4, endWord: 6, text: 'hola' }] };
    const p = plan({
      captions: { translation, tweaks: { sizePx: 100 } },
      visuals: [visual('top', 'face-circle')],
    });
    const [issue, ...rest] = faceCircleFallbackIssues(p, boxes([['9:16', 1077]]));
    expect(rest).toEqual([]);
    expect(issue).toEqual({
      severity: 'warning',
      code: 'FACE_CIRCLE_FALLBACK',
      path: 'visuals[0].layout',
      message:
        "On 9:16 the captions start at y 1077 (their tallest page, with the translation line and captions.tweaks.sizePx 100), above y 1203, the highest top that leaves room under a face-circle's board, so visuals[0] (top) is drawn full-screen there.",
      hint: 'Move the captions down (captions.translation.show false or a smaller captions.tweaks.sizePx), or use layout "split" or "full-screen".',
    });
  });

  it("blames the style's caption design when the plan sets nothing", () => {
    const p = plan({
      visuals: [visual('a', 'face-circle'), visual('b', 'face-circle', 12)],
    });
    const [issue] = faceCircleFallbackIssues(p, boxes([['9:16', 1190]]));
    expect(issue?.path).toBe('visuals');
    expect(issue?.message).toContain("(their tallest page, with the style's caption design)");
    expect(issue?.message).toContain(
      'so visuals[0] (a), visuals[1] (b) are drawn full-screen there.',
    );
    expect(issue?.hint).toBe(
      'Move the captions down (a smaller captions.tweaks.sizePx, a larger captions.tweaks.bottomY or a one-line caption preset), or use layout "split" or "full-screen".',
    );
  });
});
