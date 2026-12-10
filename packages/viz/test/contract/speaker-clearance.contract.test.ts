import { canvasSize, CanvasSchema, type CanvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { listTemplates, visualFrame } from '../../src/index.js';
import { itemBox } from '../../src/domain/item-box.js';
import { boxContains, boxesOverlap, safeBox, type Box } from '../../src/domain/safe-area.js';
import { SETTLE_AT_MS, visualOf, WINDOW, WORDS } from '../support/frames.js';
import { itemBounds } from '../support/item-bounds.js';

/**
 * A behind-speaker visual stays readable and never covers the face: with the speaker where
 * render says (a head box and a body box, as fractions of the frame), nothing it draws sits
 * behind the speaker, or it is marked to be drawn in front and is clear of the head, or it
 * draws nothing and asks render for a split (`noRoom`). Captions sit where render puts them.
 */
type Fractions = readonly [x0: number, y0: number, x1: number, y1: number];

const SPEAKERS: Readonly<Record<string, readonly Fractions[]>> = {
  centred: [
    [0.36, 0.16, 0.64, 0.42],
    [0.22, 0.42, 0.78, 1],
  ],
  'to the right': [
    [0.58, 0.1, 0.84, 0.36],
    [0.45, 0.36, 1, 1],
  ],
  'close-up': [
    [0.1, 0.05, 0.9, 0.6],
    [0, 0.5, 1, 1],
  ],
};

function toBox(size: CanvasSize, [x0, y0, x1, y1]: Fractions): Box {
  const x = Math.round(size.width * x0);
  const y = Math.round(size.height * y0);
  return { x, y, width: Math.round(size.width * x1) - x, height: Math.round(size.height * y1) - y };
}

function captionsOn(size: CanvasSize): Box {
  const x = Math.round(size.width * 0.09);
  const y = Math.round(size.height * 0.635);
  return { x, y, width: size.width - 2 * x, height: Math.round(size.height * 0.79) - y };
}

const cases = listTemplates()
  .filter((template) => template.layouts.includes('behind-speaker'))
  .flatMap((template) =>
    CanvasSchema.options.flatMap((canvas) =>
      Object.keys(SPEAKERS).map((speaker) => ({ id: template.id, canvas, speaker, template })),
    ),
  );

describe.each(cases)('$id behind a speaker $speaker at $canvas', (c) => {
  const size = canvasSize(c.canvas);
  const speakerBoxes = (SPEAKERS[c.speaker] ?? []).map((f) => toBox(size, f));
  const faceBox = speakerBoxes[0];
  const visual = visualOf(c.id, c.template.example, 'behind-speaker');
  const request = { visual, theme: { id: 't' }, size, window: WINDOW, words: WORDS };
  const captionBox = captionsOn(size);
  const settled = visualFrame({
    ...request,
    atMs: SETTLE_AT_MS + 100,
    captionBox,
    speakerBoxes,
    ...(faceBox === undefined ? {} : { faceBox }),
  });

  it('is clear of the speaker, or in front but clear of the face, or asks for a split', () => {
    if (settled.noRoom === true) {
      expect(settled.items).toEqual([]);
      return;
    }
    expect(settled.items.length).toBeGreaterThan(0);
    const keepOut = settled.inFront === true ? speakerBoxes.slice(0, 1) : speakerBoxes;
    for (const item of settled.items) {
      const box = itemBounds(item);
      const hidden = box !== undefined && keepOut.some((s) => boxesOverlap(box, s));
      expect(hidden, JSON.stringify(item).slice(0, 100)).toBe(false);
    }
  });

  it('stays readable and clear of the captions', () => {
    for (const item of settled.items) {
      const box = itemBox(item);
      if (box !== undefined) expect(boxesOverlap(box, captionBox)).toBe(false);
      if (item.kind !== 'text' || box === undefined) continue;
      expect(item.font.sizePx).toBeGreaterThanOrEqual(Math.ceil(size.height * 0.04));
      expect(boxContains(safeBox(size), box), item.text).toBe(true);
    }
  });

  it('is laid out as before when render does not say where the speaker is', () => {
    const plain = visualFrame({ ...request, atMs: SETTLE_AT_MS + 100, captionBox });
    expect(plain.inFront).toBeUndefined();
    const clear = visualFrame({
      ...request,
      atMs: SETTLE_AT_MS + 100,
      captionBox,
      speakerBoxes: [],
    });
    expect(clear).toEqual(plain);
  });
});

describe('speaker placement on the real-footage shapes', () => {
  const visual = visualOf(
    'steps-list',
    listTemplates().find((t) => t.id === 'steps-list')?.example ?? {},
    'behind-speaker',
  );
  const frame = (canvas: '9:16' | '16:9', boxes: readonly Fractions[]) => {
    const size = canvasSize(canvas);
    const speakerBoxes = boxes.map((f) => toBox(size, f));
    const request = { visual, theme: { id: 't' }, size, window: WINDOW, words: WORDS };
    return visualFrame({
      ...request,
      atMs: SETTLE_AT_MS + 100,
      speakerBoxes,
      captionBox: captionsOn(size),
    });
  };

  it('moves beside a speaker standing to one side', () => {
    expect(frame('16:9', SPEAKERS['to the right'] ?? []).inFront).toBeUndefined();
  });

  it('asks for a split on a close-up that leaves no room clear of the face', () => {
    const list = frame('9:16', SPEAKERS['close-up'] ?? []);
    expect(list.noRoom).toBe(true);
    expect(list.items).toEqual([]);
  });
});
