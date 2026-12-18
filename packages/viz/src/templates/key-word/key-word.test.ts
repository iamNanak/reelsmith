import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayItem } from '../../domain/display-list.js';
import { keyWordTemplate } from './key-word.template.js';
import { visualFrame } from '../../application/visual-frame.js';
import { PAPER_THEME } from '../../domain/theme.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  texts,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';

const word = (
  data: Record<string, unknown>,
  layout: 'lower-plate' | 'full-screen' = 'lower-plate',
) => visualOf('key-word', data, layout);
const visual = word({ word: 'Retention', sub: 'the only number that matters' });

describe('key-word', () => {
  it('lands the word fully opaque in the accent colour at the stressed word', () => {
    const settled = ofKind(frameAt(visual, SETTLE_AT_MS), 'text');
    expect(settled.map((t) => t.text).join(' ')).toBe('Retention the only number that matters');
    expect(settled[0]).toMatchObject({ color: 'accent' });
    expect(settled[0]?.opacity ?? 1).toBe(1);
    for (const line of settled.slice(1)) expect(line).toMatchObject({ color: 'text' });
    expect(settled.every((t) => (t.opacity ?? 1) === 1)).toBe(true);
    const early = ofKind(frameAt(visual, 1000), 'text')[0];
    expect(early?.opacity ?? 1).toBeLessThan(1);
  });

  it('draws the word bigger than the line under it, never under the minimum', () => {
    const [big, small] = ofKind(frameAt(visual, SETTLE_AT_MS), 'text');
    expect(big?.font.sizePx ?? 0).toBeGreaterThan(small?.font.sizePx ?? 0);
    expect(small?.font.sizePx).toBeGreaterThanOrEqual(77);
  });

  it('shows only the word when there is no line under it', () => {
    expect(texts(frameAt(word({ word: 'Hooks' }), SETTLE_AT_MS))).toEqual(['Hooks']);
  });

  it('fits a lower plate on 9:16 and 16:9', () => {
    expect(validateVisual(visual)).toEqual([]);
    expect(validateVisual(visual, { size: canvasSize('16:9') })).toEqual([]);
  });

  it('asks for a short word', () => {
    const issues = validateVisual(word({ word: 'a phrase far too long to be one key word' }));
    expect(issues.map((i) => [i.code, i.path])).toEqual([['SLOT_INVALID', 'data.word']]);
    expect(issues[0]?.message).toBe('must be at most 24 characters');
    expect(validateVisual(word({ word: 'Hi', extra: 1 }))[0]?.code).toBe('SLOT_INVALID');
  });

  it('reports a line too long for the plate', () => {
    const long = word({ word: 'Retention', sub: 'Mmmmmmmmmm Mmmmmmmmmm Mmmmmmmmmm Mmmmmmmmmm Mm' });
    expect(validateVisual(long)[0]).toMatchObject({ code: 'TEXT_TOO_LONG', path: 'data.sub' });
  });

  it('draws exactly what it drew before glyphs existed when there is no glyph', () => {
    const lines = (layout: 'lower-plate' | 'full-screen') =>
      frameAt(
        word({ word: 'Retention', sub: 'the only number that matters' }, layout),
        SETTLE_AT_MS,
      ).items.map((item) => [item.kind, item.kind === 'text' ? item.y : 0]);
    // Captured from the template before the glyph slot was added.
    expect(lines('lower-plate')).toEqual([
      ['rect', 0],
      ['text', 1059],
      ['text', 1256],
      ['text', 1345],
    ]);
    expect(lines('full-screen')).toEqual([
      ['rect', 0],
      ['text', 648],
      ['text', 865],
      ['text', 954],
    ]);
  });
});

/** Every x,y pair in path data written with absolute commands. */
function coordinates(d: string): [number, number][] {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const pairs: [number, number][] = [];
  for (let k = 0; k + 1 < nums.length; k += 2) pairs.push([nums[k] ?? 0, nums[k + 1] ?? 0]);
  return pairs;
}

function settledParts(data: Record<string, unknown>) {
  const items = frameAt(word(data, 'full-screen'), SETTLE_AT_MS).items;
  const firstText = items.find(
    (i): i is Extract<DisplayItem, { kind: 'text' }> => i.kind === 'text',
  );
  return { items, top: firstText?.y ?? 0 };
}

describe('key-word glyph', () => {
  const box = { x: 0, y: 0, width: 1080, height: 1920 };

  it('draws an icon above the word, inside the frame, in the accent colour', () => {
    const { items, top } = settledParts({ word: 'Launch', glyph: 'icon:rocket' });
    const paths = items.filter((i) => i.kind === 'path');
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(path.stroke).toMatchObject({ color: 'accent', cap: 'round', join: 'round' });
      for (const [x, y] of coordinates(path.d)) {
        expect(x).toBeGreaterThanOrEqual(box.x);
        expect(x).toBeLessThanOrEqual(box.x + box.width);
        expect(y).toBeLessThan(top);
      }
    }
  });

  it('draws an emoji as one square image above the word', () => {
    const { items, top } = settledParts({ word: 'Hot', glyph: 'emoji:🔥' });
    const images = items.filter((i) => i.kind === 'image');
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ ref: 'emoji:1f525' });
    expect(images[0]?.width).toBe(images[0]?.height);
    expect((images[0]?.y ?? 0) + (images[0]?.height ?? 0)).toBeLessThan(top);
  });

  it('fades the glyph in with the word', () => {
    const early = frameAt(word({ word: 'Hot', glyph: 'emoji:🔥' }, 'full-screen'), 1000).items;
    const image = early.find((i) => i.kind === 'image');
    const text = early.find((i) => i.kind === 'text');
    expect(image?.opacity ?? 1).toBeLessThan(1);
    expect(image?.opacity).toBe(text?.opacity);
  });

  it('draws the icon in dark ink on a white stage', () => {
    const items = visualFrame({
      visual: word({ word: 'Launch', glyph: 'icon:rocket' }, 'full-screen'),
      theme: { id: PAPER_THEME },
      size: canvasSize('9:16'),
      atMs: SETTLE_AT_MS,
      window: WINDOW,
      words: WORDS,
    }).items;
    const path = items.find((i) => i.kind === 'path');
    expect(path?.kind === 'path' ? path.stroke?.color : undefined).toBe('text');
  });

  it('rejects a glyph that is neither an icon nor an emoji', () => {
    const issues = validateVisual(word({ word: 'Hi', glyph: 'star' }));
    expect(issues.map((i) => [i.code, i.path])).toEqual([['SLOT_INVALID', 'data.glyph']]);
  });

  it('validates with a glyph on every canvas and layout', () => {
    for (const glyph of ['icon:rocket', 'emoji:🔥']) {
      for (const layout of keyWordTemplate.layouts) {
        for (const canvas of CanvasSchema.options) {
          const visual = visualOf('key-word', { ...keyWordTemplate.example, glyph }, layout);
          expect(
            validateVisual(visual, { size: canvasSize(canvas) }),
            `${glyph} ${layout} ${canvas}`,
          ).toEqual([]);
        }
      }
    }
  });
});
