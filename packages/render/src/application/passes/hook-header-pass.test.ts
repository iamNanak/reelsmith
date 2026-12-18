import { describe, expect, it } from 'vitest';
import { createFakePainter } from '../../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import { layoutHookHeader } from '../../domain/hook-header.js';
import type { DisplayListPaint, ImageSource } from '../../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { PassContext } from './layer-pass.js';
import { HookHeaderPass, type HookHeaderDraw } from './hook-header-pass.js';

const layout = layoutHookHeader({
  ...{ image: true, count: true, textTopY: 1000, safeTop: 0, centreX: 540 },
  ...{ maxWidth: 900, minTextPx: 77 },
});
if (layout === undefined) throw new Error('no layout');

const HOOK: HookHeaderDraw = {
  header: { layout, exit: { fromMs: 2800, toMs: 3300 } },
  cue: {
    image: { kind: 'file', path: '/pics/missing.png' },
    count: { from: 0, to: 4500, grouping: 'western' },
    colors: { plate: '#111111', text: '#FFFFFF' },
  },
  visibleFromMs: 1000,
  visibleToMs: 4300,
  measure: (text, fontPx) => text.length * fontPx * 0.5,
  font: { family: 'RS Latin', weight: 700 },
};

const FRAME = {} as RgbaFrame;
const ctx = (atMs: number): PassContext => ({
  index: 0,
  atMs,
  view: undefined,
  marks: { drawnUnderSpeaker: false },
});

function setUp(images: ImageSource = { image: () => undefined }) {
  const surface = createFakeSurface({ width: 1080, height: 1920 });
  const painter = createFakePainter();
  const painted: DisplayListPaint[] = [];
  const recording = {
    paintDisplayList: (paint: DisplayListPaint) => {
      painted.push(paint);
      return painter.paintDisplayList(paint);
    },
  };
  const pass = new HookHeaderPass({ surface, painter: recording, images, hook: HOOK });
  return { surface, pass, painted };
}

describe('HookHeaderPass', () => {
  it("draws the header only inside the hook's visible range", () => {
    const { surface, pass } = setUp();
    for (const atMs of [0, 999, 1000, 2500, 4299, 4300, 6000]) pass.render(FRAME, ctx(atMs));
    // 1000 (its first frame), 2500 and 4299 (the last of its exit fade); never outside.
    expect(surface.calls).toEqual(['layer', 'layer', 'layer']);
  });

  it('missing image → number still drawn, HOOK_IMAGE_MISSING once', () => {
    const { surface, pass, painted } = setUp();
    pass.render(FRAME, ctx(1500));
    pass.render(FRAME, ctx(2500));
    expect(surface.calls).toEqual(['layer', 'layer']);
    const kinds = painted.at(-1)?.list.items.map((item) => item.kind);
    expect(kinds).toEqual(['image', 'rect', 'text']);
    expect(pass.missingImages).toEqual(['/pics/missing.png']);
  });

  it('reuses the painted region while the list is unchanged', () => {
    const dot = { width: 1, height: 1, data: new Uint8Array(4) };
    const { pass, painted } = setUp({ image: () => dot });
    pass.render(FRAME, ctx(2500));
    pass.render(FRAME, ctx(2600));
    expect(painted.length).toBe(1);
    expect(pass.missingImages).toEqual([]);
  });
});
