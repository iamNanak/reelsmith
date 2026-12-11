import type { BrollItem } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import { BROLL_STYLE_DEFAULTS } from '../../domain/broll-style.js';
import type { BrollTransition } from '../../domain/broll-style-types.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { ImageDraw, RgbaImage } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';
import { BrollPass, brollContextAt, brollDrawRanges } from './broll-pass.js';
import type { PassContext } from './layer-pass.js';

const SIZE = { width: 100, height: 200 };
const FRAME: RgbaFrame = { ...SIZE, data: new Uint8Array(SIZE.width * SIZE.height * 4) };
const fade = BROLL_STYLE_DEFAULTS.transitions.fade as BrollTransition;
const slide: BrollTransition = {
  ...fade,
  label: 'Slide',
  durationMs: 300,
  minMs: 100,
  from: { opacity: 1, xPct: 100, yPct: 0, scale: 1 },
};

function image(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4).fill(200) };
}

function art(hasAlpha = false): BrollArt {
  return { picture: { image: image(40, 50), hasAlpha } };
}

function placed(layout: BrollItem['layout'], extra: Partial<PlacedBroll> = {}): PlacedBroll {
  const item: BrollItem = {
    id: layout,
    path: `/pics/${layout}.png`,
    anchor: { startWord: 0, endWord: 1 },
    layout,
  };
  return {
    item,
    index: 0,
    transitionId: 'fade',
    delayedByHook: false,
    startMs: 1000,
    endMs: 3000,
    entryMs: 200,
    exitMs: 200,
    entry: fade,
    layout,
    box: { x: 10, y: 40, width: 80, height: 100 },
    mode: 'cover',
    backdrop: 'none',
    ...extra,
  };
}

function ctx(atMs: number): PassContext {
  return { index: 0, atMs, view: undefined, marks: { drawnUnderSpeaker: false } };
}

/** A fake surface that also keeps every ImageDraw. */
function recording() {
  const surface = createFakeSurface(SIZE);
  const draws: ImageDraw[] = [];
  const drawImage = surface.drawImage.bind(surface);
  surface.drawImage = (draw) => {
    draws.push(draw);
    drawImage(draw);
  };
  return { surface, draws };
}

describe('BrollPass', () => {
  it('front pass draws dim + card + picture for card mid-window (3 drawImage calls), nothing outside the window', () => {
    const { surface, draws } = recording();
    const card = placed('card', {
      backdrop: 'card',
      dimOpacity: 0.5,
      radiusPx: 4,
      border: { color: '#FFFFFF', widthPx: 2 },
    });
    const pass = new BrollPass({
      surface,
      placed: [card],
      art: new Map([['card', art(true)]]),
      layer: 'front',
    });
    for (const atMs of [500, 2000, 3000]) pass.render(FRAME, ctx(atMs));
    expect(surface.calls).toEqual(['image', 'image', 'image']);
    const [dim, fill, picture] = draws;
    expect(dim).toMatchObject({ dest: { x: 0, y: 0, ...SIZE }, opacity: 0.5 });
    expect(fill).toMatchObject({ dest: card.box, radiusPx: 4, opacity: 1 });
    expect(picture).toMatchObject({ dest: card.box, radiusPx: 4, border: card.border });
    // The same dim picture object every frame, so the surface uploads it once.
    pass.render(FRAME, ctx(2100));
    expect(draws[3]?.image).toBe(dim?.image);
  });

  it('an opaque picture needs no card fill or black backdrop behind it', () => {
    const { surface } = recording();
    const pass = new BrollPass({
      surface,
      placed: [
        placed('card', { backdrop: 'card', dimOpacity: 0.5 }),
        placed('full', { backdrop: 'black', startMs: 4000, endMs: 5000 }),
      ],
      art: new Map([
        ['card', art(false)],
        ['full', art(false)],
      ]),
      layer: 'front',
    });
    pass.render(FRAME, ctx(2000));
    pass.render(FRAME, ctx(4500));
    expect(surface.calls).toEqual(['image', 'image', 'image']);
  });

  it('behind pass draws only cutout and marks drawnUnderSpeaker', () => {
    const { surface } = recording();
    const input = {
      surface,
      placed: [placed('cutout'), placed('overlay')],
      art: new Map([
        ['cutout', art()],
        ['overlay', art()],
      ]),
    };
    const behind = ctx(2000);
    new BrollPass({ ...input, layer: 'behind' }).render(FRAME, behind);
    expect(surface.calls).toEqual(['image']);
    expect(behind.marks.drawnUnderSpeaker).toBe(true);
    const front = ctx(2000);
    new BrollPass({ ...input, layer: 'front' }).render(FRAME, front);
    expect(surface.calls).toEqual(['image', 'image']);
    expect(front.marks.drawnUnderSpeaker).toBe(false);
  });

  it('slide entry: first frame dest.x = box.x + box.width; hold frame dest = box', () => {
    const { surface, draws } = recording();
    const box = { x: 10, y: 40, width: 80, height: 100 };
    const pass = new BrollPass({
      surface,
      placed: [placed('overlay', { entry: slide, entryMs: 300, exitMs: 300, box })],
      art: new Map([['overlay', art()]]),
      layer: 'front',
    });
    pass.render(FRAME, ctx(1000));
    pass.render(FRAME, ctx(2000));
    expect(draws[0]?.dest).toEqual({ ...box, x: box.x + box.width });
    expect(draws[1]?.dest).toEqual(box);
    // Cover: the picture's 40×50 is cropped to the box's 4:5 shape, all of it here.
    expect(draws[1]?.src).toEqual({ x: 0, y: 0, width: 40, height: 50 });
  });

  it('fit draws the blurred backdrop over the whole frame, then the contained picture', () => {
    const { surface, draws } = recording();
    const backdrop = image(SIZE.width, SIZE.height);
    const pass = new BrollPass({
      surface,
      placed: [placed('fit', { mode: 'contain', backdrop: 'blur', box: { x: 0, y: 0, ...SIZE } })],
      art: new Map([['fit', { ...art(), backdrop }]]),
      layer: 'front',
    });
    pass.render(FRAME, ctx(2000));
    expect(draws.map((draw) => draw.image)).toEqual([backdrop, art().picture.image]);
    expect(draws[0]?.dest).toEqual({ x: 0, y: 0, ...SIZE });
    // 40×50 contained in 100×200: 100 wide, 125 high, centred.
    expect(draws[1]?.dest).toEqual({ x: 0, y: 37.5, width: 100, height: 125 });
    expect(draws[1]?.src).toBeUndefined();
    expect(draws.map((draw) => draw.reuseKey)).toEqual([undefined, undefined]);
  });

  it('clip art draws with reuseKey = item id, its fit backdrop with `${id}:backdrop`', () => {
    const { surface, draws } = recording();
    const backdrop = image(SIZE.width, SIZE.height);
    const pass = new BrollPass({
      surface,
      placed: [placed('fit', { mode: 'contain', backdrop: 'blur', box: { x: 0, y: 0, ...SIZE } })],
      art: new Map([['fit', { ...art(), backdrop, clip: true as const }]]),
      layer: 'front',
    });
    pass.render(FRAME, ctx(2000));
    expect(draws.map((draw) => draw.reuseKey)).toEqual(['fit:backdrop', 'fit']);
  });
});

describe('brollContextAt', () => {
  it('hides back cues while a covering layout is on; covers the frame only for a held full or fit', () => {
    const list = [
      placed('full', { startMs: 1000, endMs: 3000 }),
      placed('overlay', { startMs: 4000, endMs: 5000 }),
      placed('cutout', { startMs: 6000, endMs: 7000 }),
    ];
    expect(brollContextAt(list, 500)).toEqual({
      hidesBackCues: false,
      coversFrame: false,
      split: false,
    });
    expect(brollContextAt(list, 1100)).toEqual({
      hidesBackCues: true,
      coversFrame: false,
      split: false,
    });
    expect(brollContextAt(list, 2000)).toEqual({
      hidesBackCues: true,
      coversFrame: true,
      split: false,
    });
    expect(brollContextAt(list, 2900)).toEqual({
      hidesBackCues: true,
      coversFrame: false,
      split: false,
    });
    expect(brollContextAt(list, 4500)).toEqual({
      hidesBackCues: false,
      coversFrame: false,
      split: false,
    });
    expect(brollContextAt(list, 6500)).toEqual({
      hidesBackCues: true,
      coversFrame: false,
      split: false,
    });
  });

  it('a transition that rests shrunk or see-through never covers the frame', () => {
    const shrunk = { ...fade, to: { ...fade.to, scale: 0.9 } };
    const faint = { ...fade, to: { ...fade.to, opacity: 0.8 } };
    for (const entry of [shrunk, faint]) {
      expect(brollContextAt([placed('fit', { entry })], 2000).coversFrame).toBe(false);
    }
  });

  it('flags a B-roll split only while one is on screen', () => {
    const split = [placed('split-top', { startMs: 1000, endMs: 2000 })];
    expect(brollContextAt(split, 1500).split).toBe(true);
    expect(brollContextAt(split, 2000).split).toBe(false);
    expect(brollContextAt([placed('card')], 1500).split).toBe(false);
  });

  it('covers the frame while a held full predecessor sits under the next entry', () => {
    const back = [
      placed('full', { startMs: 1000, endMs: 2000, exitMs: 0 }),
      placed('overlay', { startMs: 2000, endMs: 3000 }),
    ];
    expect(brollContextAt(back, 2100).coversFrame).toBe(true);
    expect(brollContextAt(back, 2200).coversFrame).toBe(false);
  });

  it('a held full under an entering cutout does not cover the frame (the speaker keeps drawing)', () => {
    const back = [
      placed('full', { startMs: 1000, endMs: 2000, exitMs: 0 }),
      placed('cutout', { startMs: 2000, endMs: 3000 }),
    ];
    expect(brollContextAt(back, 2100).coversFrame).toBe(false);
  });
});

describe('BrollPass back to back', () => {
  const a = placed('full', { startMs: 1000, endMs: 2000, exitMs: 0 });
  const b = { ...placed('full', { startMs: 2000, endMs: 3000 }), item: { ...a.item, id: 'b' } };
  const arts = new Map([
    ['full', art()],
    ['b', art()],
  ]);

  it("keeps the first at rest under the second's entry, then stops", () => {
    const { surface, draws } = recording();
    const pass = new BrollPass({ surface, placed: [a, b], art: arts, layer: 'front' });
    pass.render(FRAME, ctx(2100));
    expect(draws.map((d) => d.opacity)).toEqual([1, expect.any(Number)]);
    expect(draws[1]?.opacity).toBeLessThan(1);
    expect(draws[0]?.image).toBe(arts.get('full')?.picture.image);
    expect(draws[0]?.dest).toEqual(a.box);
    draws.splice(0);
    pass.render(FRAME, ctx(2200));
    expect(draws.map((d) => d.image)).toEqual([arts.get('b')?.picture.image]);
  });

  it('holds nothing when the first has an exit or a gap is too long', () => {
    const { surface, draws } = recording();
    const exits = { ...a, exitMs: 200 };
    const far = { ...b, startMs: 2400, endMs: 3400 };
    new BrollPass({ surface, placed: [exits, b], art: arts, layer: 'front' }).render(
      FRAME,
      ctx(2100),
    );
    new BrollPass({ surface, placed: [a, far], art: arts, layer: 'front' }).render(
      FRAME,
      ctx(2450),
    );
    expect(draws.map((d) => d.image)).toEqual([
      arts.get('b')?.picture.image,
      arts.get('b')?.picture.image,
    ]);
  });

  it('brollDrawRanges: the held first is kept until the next one has entered', () => {
    expect(brollDrawRanges([a, b])).toEqual(
      new Map([
        ['full', { startMs: 1000, endMs: 2000 + b.entryMs }],
        ['b', { startMs: 2000, endMs: 3000 }],
      ]),
    );
    const exits = { ...a, exitMs: 200 };
    expect(brollDrawRanges([exits, b]).get('full')).toEqual({ startMs: 1000, endMs: 2000 });
  });
});
