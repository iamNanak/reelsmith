import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualFrame } from '../../application/visual-frame.js';
import { visualActiveRange } from '../../domain/motion.js';
import { frameAt, ofKind, texts, visualOf, WINDOW, WORDS } from '../../../test/support/frames.js';
import { KEN_BURNS_ZOOM, kenBurns } from './photo.template.js';

const photo = (
  data: Record<string, unknown> = {},
  layout: 'full-screen' | 'split' = 'full-screen',
) => visualOf('photo', { image: '/pics/cinema.jpg', ...data }, layout);
const range = visualActiveRange({ window: WINDOW, words: WORDS });
const pictureAt = (atMs: number, visual = photo(), canvas: '9:16' | '16:9' = '9:16') =>
  ofKind(frameAt(visual, atMs, canvas), 'image')[0];

describe('photo', () => {
  it('fills the whole frame, full-bleed, on every canvas', () => {
    expect(pictureAt(1500)).toMatchObject({
      ref: '/pics/cinema.jpg',
      x: 0,
      y: 0,
      width: 1080,
      height: 1920,
    });
    expect(pictureAt(1500, photo(), '16:9')).toMatchObject({ width: 1920, height: 1080 });
  });

  it('fills the top half of a split down to the seam, leaving the speaker below', () => {
    const list = frameAt(photo({}, 'split'), WINDOW.startMs);
    expect(ofKind(list, 'image')[0]).toMatchObject({ x: 0, y: 0, width: 1080, height: 958 });
    expect(list.items.at(-1)?.kind).toBe('image');
  });

  it('pushes in slowly at a constant speed from the first frame to the last', () => {
    const zooms = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const at = range.startMs + f * (range.endMs - range.startMs - 1);
      return pictureAt(at)?.cover?.zoom ?? 0;
    });
    expect(zooms[0]).toBeCloseTo(1, 2);
    expect(zooms[4]).toBeCloseTo(KEN_BURNS_ZOOM, 2);
    const steps = zooms.slice(1).map((z, i) => z - (zooms[i] ?? 0));
    for (const step of steps) expect(step).toBeCloseTo(steps[0] ?? 0, 3);
  });

  it('pulls out and pans across without leaving the picture', () => {
    expect(kenBurns('pull-out', 0).zoom).toBe(KEN_BURNS_ZOOM);
    expect(kenBurns('pull-out', 1).zoom).toBe(1);
    expect(kenBurns('pan-left', 0)).toEqual({ zoom: KEN_BURNS_ZOOM, x: 1, y: 0.5 });
    expect(kenBurns('pan-right', 1)).toEqual({ zoom: KEN_BURNS_ZOOM, x: 1, y: 0.5 });
    expect(kenBurns('pan-right', 7).x).toBe(1);
  });

  it('fades in on full-screen and cuts in on a split', () => {
    const at = range.startMs + 100;
    expect(pictureAt(at)?.opacity ?? 1).toBeLessThan(1);
    const split = frameAt(photo({}, 'split'), WINDOW.startMs);
    expect(ofKind(split, 'image')[0]?.opacity ?? 1).toBe(1);
  });

  it('draws a short caption on a plate inside the safe area', () => {
    const list = frameAt(photo({ caption: 'Sanxingdui' }), 2000);
    expect(texts(list)).toEqual(['Sanxingdui']);
    expect(ofKind(list, 'rect').some((r) => r.fill === 'background' && r.width < 1080)).toBe(true);
  });

  it('stays on screen over the captions: they are drawn on top of the picture', () => {
    const captionBox = { x: 97, y: 1219, width: 886, height: 298 };
    const list = visualFrame({
      visual: photo(),
      theme: { id: 't' },
      size: canvasSize('9:16'),
      atMs: 2000,
      window: WINDOW,
      words: WORDS,
      captionBox,
    });
    expect(ofKind(list, 'image')).toHaveLength(1);
  });

  it('asks for a picture file it can decode', () => {
    const issues = validateVisual(photo({ image: '/clips/street.mp4' }));
    expect(issues.map((i) => [i.code, i.path])).toEqual([['SLOT_INVALID', 'data.image']]);
    expect(issues[0]?.message).toContain('find_broll');
    expect(validateVisual(photo({ move: 'spin' })).map((i) => i.path)).toEqual(['data.move']);
  });

  it('allows full-screen and split only', () => {
    const issues = validateVisual(visualOf('photo', { image: '/a.png' }, 'lower-plate'));
    expect(issues.length).toBeGreaterThan(0);
  });

  it('keeps a wide picture wide: 4:3 at full width, above centre, on white, still', () => {
    const visual = photo({ frame: 'wide' });
    const list = frameAt(visual, range.startMs + 1500);
    expect(ofKind(list, 'rect').find((r) => r.fill === '#ffffff')).toMatchObject({
      x: 0,
      y: 0,
      width: 1080,
      height: 1920,
      fill: '#ffffff',
    });
    const picture = ofKind(list, 'image')[0];
    expect(picture).toMatchObject({ x: 0, width: 1080, height: 810, cover: { zoom: 1 } });
    expect((picture?.y ?? 0) + 405).toBeCloseTo(1920 * 0.42, -1);
    const errors = validateVisual(visual).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });
});
