import { canvasSize, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { VisualFrameFn, VisualFrameRequest } from '../ports/visual-frames.port.js';
import { createPasses } from './frame-passes.js';
import { fallbackIssue, settleFallbacks } from './visual-fallbacks.js';
import type { ScheduledVisual } from './visual-setup.js';

/** A talking head filling the middle band: the head 30–55% down a 1080×1920 frame. */
const HEAD = { x: 300, y: 576, width: 480, height: 480 };
const BODY = { x: 100, y: 1056, width: 880, height: 864 };

function scheduled(id: string, layout: Visual['layout'], face = true): ScheduledVisual {
  const visual: Visual = {
    id,
    template: 'stat-counter',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: { value: 15, label: 'image references per shot' },
    theme: 'style-default',
  };
  const base = { visual, theme: defaultTheme(), window: { startMs: 0, endMs: 1000 }, words: [] };
  if (!face) return base;
  return { ...base, speakerBoxes: [HEAD, BODY], faceBox: HEAD, splitAim: { x: 0.5, y: 0.42 } };
}

const rect = { kind: 'rect' as const, x: 0, y: 0, width: 10, height: 10, fill: 'accent' as const };

/** viz's answer for a face with no clear room: nothing drawn, `noRoom`, unless it is a split. */
function noRoomUnlessSplit(asked: VisualFrameRequest[]): VisualFrameFn {
  return (request) => {
    asked.push(request);
    const placed = request.visual.layout !== 'split' && request.faceBox !== undefined;
    return placed ? { items: [], noRoom: true } : { items: [rect] };
  };
}

describe('settleFallbacks', () => {
  const place = { size: canvasSize('9:16') };

  it.each(['lower-plate', 'behind-speaker'] as const)(
    'shows a %s visual with no face-clear room as a split aimed at the face',
    (layout) => {
      const settled = settleFallbacks([scheduled('v', layout)], noRoomUnlessSplit([]), place);
      expect(settled.scheduled[0]?.visual.layout).toBe('split');
      expect(settled.scheduled[0]?.faceBox).toBeUndefined();
      expect(settled.splits).toEqual([
        { range: { startMs: 0, endMs: 1000 }, aim: { x: 0.5, y: 0.42 } },
      ]);
      expect(settled.fallbacks).toEqual([{ id: 'v', from: layout, to: 'split' }]);
    },
  );

  it('top-card over the face falls back to lower-plate', () => {
    const asked: VisualFrameRequest[] = [];
    const frames: VisualFrameFn = (request) => {
      asked.push(request);
      return request.visual.layout === 'top-card' ? { items: [], noRoom: true } : { items: [rect] };
    };
    const settled = settleFallbacks([scheduled('v', 'top-card')], frames, place);
    expect(settled.scheduled[0]?.visual.layout).toBe('lower-plate');
    expect(settled.splits).toEqual([]);
    expect(settled.fallbacks).toEqual([{ id: 'v', from: 'top-card', to: 'lower-plate' }]);
    expect(fallbackIssue(settled.fallbacks)?.message).toContain('top-card → lower-plate');
  });

  it('top-card with no room anywhere becomes split', () => {
    const settled = settleFallbacks([scheduled('v', 'top-card')], noRoomUnlessSplit([]), place);
    expect(settled.scheduled[0]?.visual.layout).toBe('split');
    expect(settled.splits).toEqual([
      { range: { startMs: 0, endMs: 1000 }, aim: { x: 0.5, y: 0.42 } },
    ]);
    expect(settled.fallbacks).toEqual([{ id: 'v', from: 'top-card', to: 'split' }]);
  });

  it('top-card clear of the face is unchanged', () => {
    const items = [scheduled('v', 'top-card')];
    const fits: VisualFrameFn = () => ({ items: [rect] });
    const settled = settleFallbacks(items, fits, place);
    expect(settled.scheduled).toEqual(items);
    expect(settled.fallbacks).toEqual([]);
  });

  it('keeps the reel motion family on a visual moved to a split', () => {
    const item = { ...scheduled('v', 'lower-plate'), family: 'pop' as const };
    const settled = settleFallbacks([item], noRoomUnlessSplit([]), place);
    expect(settled.scheduled[0]?.visual.layout).toBe('split');
    expect(settled.scheduled[0]?.family).toBe('pop');
  });

  it('falls back to full-screen where the canvas cannot split', () => {
    const wide = { size: canvasSize('16:9') };
    const settled = settleFallbacks([scheduled('v', 'lower-plate')], noRoomUnlessSplit([]), wide);
    expect(settled.splits).toEqual([]);
    expect(settled.fallbacks).toEqual([{ id: 'v', from: 'lower-plate', to: 'full-screen' }]);
  });

  it('keeps visuals that fit, or that render has no face for', () => {
    const fits: VisualFrameFn = () => ({ items: [rect] });
    const items = [scheduled('a', 'lower-plate'), scheduled('b', 'lower-plate', false)];
    expect(settleFallbacks(items, fits, place).scheduled).toEqual(items);
    const asked: VisualFrameRequest[] = [];
    const none = settleFallbacks([items[1] as ScheduledVisual], noRoomUnlessSplit(asked), place);
    expect(none.fallbacks).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('warns, naming each fallback', () => {
    expect(fallbackIssue([])).toBeUndefined();
    const issue = fallbackIssue([{ id: 'v', from: 'lower-plate', to: 'split' }]);
    expect(issue?.code).toBe('VISUAL_LAYOUT_FALLBACK');
    expect(issue?.message).toContain('"v" (lower-plate → split)');
  });
});

describe('createPasses with a visual that has no face-clear room', () => {
  it('splits the screen for it and draws it in the top half', async () => {
    const asked: VisualFrameRequest[] = [];
    const size = canvasSize('9:16');
    const visuals = {
      frames: noRoomUnlessSplit(asked),
      images: { image: () => undefined },
      size,
      scheduled: [scheduled('v', 'lower-plate')],
    };
    const draw = createPasses({
      surface: createFakeSurface(size),
      painter: createFakePainter(),
      rate: { num: 30, den: 1 },
      cues: [],
      captions: { pages: [], layouts: [] },
      look: captionLookFor(frameLayout(size, size)),
      maskReady: false,
      skipSpeakerOverOwnFootage: true,
      visuals,
      splits: { candidates: [], source: size },
    });
    for await (const frame of syntheticSource({ frameCount: 1, mask: false }).frames()) {
      draw.draw(frame, 0);
    }
    expect(draw.splitRanges).toEqual([{ startMs: 0, endMs: 1000 }]);
    expect(draw.visualFallbacks).toEqual([{ id: 'v', from: 'lower-plate', to: 'split' }]);
    expect(asked.at(-1)?.visual.layout).toBe('split');
    expect(draw.emptySplitFrames).toBe(0);
  });
});
