import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { defaultTheme } from '../../domain/visual-themes.js';
import type { DisplayListPainter } from '../../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { DisplayItem, VisualFrameFn } from '../../ports/visual-frames.port.js';
import type { ScheduledVisual } from '../visual-setup.js';
import type { PassContext } from './layer-pass.js';
import { VisualPass } from './visual-pass.js';

const CARD: DisplayItem = { kind: 'rect', x: 0, y: 0, width: 10, height: 10, fill: 'accent' };
const VISUAL = {
  visual: { id: 'v1', layout: 'full' },
  theme: defaultTheme(),
  window: { startMs: 0, endMs: 1000 },
  words: [],
} as unknown as ScheduledVisual;
const FRAME = { width: 1, height: 1, data: new Uint8Array(4) } as RgbaFrame;

function run(frames: VisualFrameFn, times: number[]): number {
  let painted = 0;
  const painter: DisplayListPainter = {
    paintDisplayList: () => {
      painted += 1;
      return { region: undefined, missingImages: [] };
    },
  };
  const pass = new VisualPass({
    surface: {} as Surface,
    painter,
    frames,
    images: { image: () => undefined },
    size: canvasSize('16:9'),
    visuals: [VISUAL],
  });
  times.forEach((atMs) => {
    pass.render(FRAME, { atMs, marks: { drawnUnderSpeaker: false } } as PassContext);
  });
  return painted;
}

describe('VisualPass paint cache', () => {
  it('repaints when only an item transform changes', () => {
    const frames: VisualFrameFn = ({ atMs }) => ({
      items: [{ ...CARD, transform: { scale: 1 + atMs / 1000, originX: 5, originY: 5 } }],
    });
    expect(run(frames, [0, 40])).toBe(2);
  });

  it('reuses the painted frame when nothing changed', () => {
    expect(run(() => ({ items: [CARD] }), [0, 40])).toBe(1);
  });
});

describe('VisualPass empty face-circle frames', () => {
  const circle = { x: 0, y: 0, width: 4, height: 4 };
  const on = { atMs: 0, faceCircle: { circle, src: circle, boardBottom: 0 } };
  const item = (id: string, layout: string) =>
    ({ ...VISUAL, visual: { id, layout } }) as unknown as ScheduledVisual;

  function empties(frames: VisualFrameFn, at: object, behindSpeaker = false): number {
    const region = { box: circle, data: new Uint8Array(64) };
    const pass = new VisualPass({
      surface: { drawLayer: () => undefined } as unknown as Surface,
      painter: { paintDisplayList: () => ({ region, missingImages: [] }) },
      frames,
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      visuals: [item('fc', 'face-circle'), item('other', 'lower-plate')],
      behindSpeaker,
    });
    pass.render(FRAME, { marks: { drawnUnderSpeaker: false }, ...at } as PassContext);
    return pass.emptyFaceCircleFrames;
  }

  it('counts a face-circle frame where its visual drew nothing', () => {
    const others: VisualFrameFn = ({ visual }) => ({ items: visual.id === 'fc' ? [] : [CARD] });
    expect(empties(others, on)).toBe(1);
  });

  it('does not count when the visual drew, off a face-circle, or in the behind pass', () => {
    expect(empties(() => ({ items: [CARD] }), on)).toBe(0);
    expect(empties(() => ({ items: [] }), { atMs: 0 })).toBe(0);
    expect(empties(() => ({ items: [] }), on, true)).toBe(0);
  });
});
