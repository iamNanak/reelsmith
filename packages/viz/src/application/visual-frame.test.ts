import { canvasSize, type VizSpec } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { entranceMs } from '../domain/entrances.js';
import { LEAD_MS, motionAt, visualActiveRange } from '../domain/motion.js';
import { contentBox } from '../domain/safe-area.js';
import { visualFrame, type VisualFrameRequest } from './visual-frame.js';

const size = canvasSize('9:16');
const window = { startMs: 1000, endMs: 2500 };

interface Shown {
  readonly template: string;
  readonly data: Record<string, unknown>;
}

const COUNTER: Shown = {
  template: 'stat-counter',
  data: { value: 29, unit: 'USD', label: 'a month' },
};
const PHOTO: Shown = { template: 'photo', data: { image: '/pics/cinema.jpg' } };

function request(
  layout: VizSpec['layout'],
  atMs: number,
  { template, data }: Shown = COUNTER,
): VisualFrameRequest {
  const visual: VizSpec = {
    template,
    anchor: { startWord: 0, endWord: 3 },
    layout,
    data,
    theme: 'style-default',
  };
  return { visual, theme: { id: 'test' }, size, atMs, window };
}

/** 100 ms into the visual's life (it starts LEAD_MS before its first word). */
const at100 = window.startMs - LEAD_MS + 100;

describe('visualFrame with a motion family', () => {
  it('pops the content in about the unshifted content box, never past 1.12', () => {
    const list = visualFrame({ ...request('full-screen', at100), family: 'pop' });
    const [backdrop, ...content] = list.items;
    expect(backdrop?.transform).toBeUndefined();
    expect(content.length).toBeGreaterThan(0);
    const box = contentBox('full-screen', size);
    for (const item of content) {
      expect(item.transform?.scale).toBeLessThan(1.12);
      // No entry rise: the pop's origin is the content box's own centre.
      expect(item.transform?.originY).toBe(box.y + box.height / 2);
    }
  });

  it('settles to the same content as no entrance once the entrance is over', () => {
    const late = window.endMs;
    const popped = visualFrame({ ...request('full-screen', late), family: 'pop' });
    expect(popped).toEqual(visualFrame(request('full-screen', late)));
  });

  it('checks the captions on the settled content, so a slide-in never blinks out', () => {
    const captionBox = { x: 90, y: 1250, width: 900, height: 260 };
    const plain = visualFrame({ ...request('lower-plate', at100), captionBox });
    const slide = visualFrame({ ...request('lower-plate', at100), captionBox, family: 'slide' });
    expect(plain.items.length).toBeGreaterThan(0);
    expect(slide.items.length).toBe(plain.items.length);
    expect(slide.items.slice(1).every((item) => (item.transform?.dy ?? 0) > 0)).toBe(true);
  });

  it('never gives a hard-cut split an entrance', () => {
    const plain = visualFrame(request('split', window.startMs + 100));
    const family = visualFrame({ ...request('split', window.startMs + 100), family: 'pop' });
    expect(family).toEqual(plain);
    expect(family.items.some((item) => item.transform !== undefined)).toBe(false);
  });

  it('never types a number: type keeps the full counter string mid-entrance', () => {
    const numbers = (family: 'pop' | 'type'): string[] =>
      visualFrame({ ...request('full-screen', at100), family })
        .items.flatMap((item) => (item.kind === 'text' ? [item.text] : []))
        .filter((text) => /\d/u.test(text));
    expect(numbers('type').length).toBeGreaterThan(0);
    expect(numbers('type')).toEqual(numbers('pop'));
  });

  it.each(['pop', 'slide'] as const)('gives a full-bleed photo no %s geometry', (family) => {
    const list = visualFrame({ ...request('full-screen', at100, PHOTO), family });
    const image = list.items.find((item) => item.kind === 'image');
    expect(image).toMatchObject({ x: 0, y: 0, width: size.width, height: size.height });
    expect(image?.transform).toBeUndefined();
  });
});

describe('a visual with an entrance fades out no slower than it entered', () => {
  // The next visual starts 700 ms after this one does, so this one lives 700 ms.
  const first = visualActiveRange(request('full-screen', 0));
  const short = { ...request('full-screen', 0), exitByMs: first.startMs + 700 };
  const range = visualActiveRange(short);
  const opacityAt = (atMs: number, family?: 'pop'): number =>
    visualFrame({ ...short, atMs, ...(family === undefined ? {} : { family }) }).items[0]
      ?.opacity ?? 1;
  /** From the last ms at peak opacity (the end of the hold) to the first ms at opacity 0. */
  const fade = (family?: 'pop'): { from: number; to: number } => {
    const ms = Array.from({ length: range.endMs - range.startMs }, (_, i) => range.startMs + i);
    const peak = Math.max(...ms.map((at) => opacityAt(at, family)));
    const from = ms.findLast((at) => opacityAt(at, family) === peak) ?? range.endMs;
    const to = ms.find((at) => at > from && opacityAt(at, family) <= 0) ?? range.endMs;
    return { from, to };
  };

  it('fades over at most the entrance length', () => {
    const durationMs = motionAt(short, range.startMs)?.durationMs ?? 0;
    expect(durationMs).toBe(700);
    const { from, to } = fade('pop');
    expect(to - from).toBeLessThanOrEqual(entranceMs('pop', durationMs));
  });

  it('keeps the usual, slower fade when there is no entrance', () => {
    const { from, to } = fade();
    expect(to - from).toBeGreaterThan(entranceMs('pop', 700));
  });

  it('face-circle draws an opaque backdrop over the whole frame and a disc under the circle', () => {
    const list = visualFrame(request('face-circle', window.startMs + 100));
    const [backdrop, disc] = list.items;
    expect(backdrop).toMatchObject({ kind: 'rect', x: 0, y: 0, width: 1080, height: 1920 });
    expect(backdrop?.opacity ?? 1).toBe(1);
    expect(disc).toMatchObject({ kind: 'rect', x: 335, y: 1356, width: 410, height: 410 });
    expect(disc).toMatchObject({ radius: 205 });
    expect(disc?.opacity ?? 1).toBe(1);
  });

  it('face-circle cuts hard: full opacity on the first active frame, empty just before', () => {
    const active = visualActiveRange({ window, hardCut: true });
    const first = visualFrame(request('face-circle', active.startMs));
    expect(first.items.length).toBeGreaterThan(0);
    expect(first.items.every((item) => (item.opacity ?? 1) === 1)).toBe(true);
    expect(visualFrame(request('face-circle', active.startMs - 1)).items).toEqual([]);
    expect(visualFrame(request('face-circle', active.endMs)).items).toEqual([]);
  });

  it('never gives a face-circle an entrance', () => {
    const at = window.startMs + 100;
    const family = visualFrame({ ...request('face-circle', at), family: 'pop' });
    expect(family).toEqual(visualFrame(request('face-circle', at)));
    expect(family.items.some((item) => item.transform !== undefined)).toBe(false);
  });

  it('face-circle on 16:9 draws like full-screen', () => {
    const wide = (layout: VizSpec['layout']) => ({
      ...request(layout, window.startMs + 500),
      size: canvasSize('16:9'),
    });
    expect(visualFrame(wide('face-circle'))).toEqual(visualFrame(wide('full-screen')));
  });
});
