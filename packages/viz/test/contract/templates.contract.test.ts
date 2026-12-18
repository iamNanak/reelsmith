import { canvasSize, CanvasSchema, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  ENTRY_MS,
  isDisplayColor,
  listTemplates,
  safeBox,
  validateVisual,
  visualActiveRange,
  type DisplayItem,
} from '../../src/index.js';
import { boxContains } from '../../src/domain/safe-area.js';
import { estimateTextWidth } from '../../src/domain/text-fit.js';
import { frameAt, SETTLE_AT_MS, visualOf, WINDOW, WORDS } from '../support/frames.js';

/** Every registered template, on every canvas and in every layout it supports, obeys these. */

const CANVASES: readonly Canvas[] = CanvasSchema.options;

function colorsOf(item: DisplayItem): string[] {
  switch (item.kind) {
    case 'rect':
      return [item.fill];
    case 'text':
      return [item.color, ...(item.highlights ?? []).map((h) => h.fill)];
    case 'path':
      return [item.fill, item.stroke?.color].filter(
        (c): c is NonNullable<typeof c> => c !== undefined,
      );
    case 'image':
      return [];
  }
}

function textBox(item: Extract<DisplayItem, { kind: 'text' }>) {
  const width = estimateTextWidth(item.text, item.font.sizePx);
  const left = { left: item.x, center: item.x - width / 2, right: item.x - width }[item.align];
  return { x: left, y: item.y, width, height: item.font.sizePx };
}

const range = visualActiveRange({ window: WINDOW, words: WORDS });

describe.each(listTemplates().map((t) => [t.id, t] as const))('template %s', (_id, template) => {
  it('has an example that passes its own validation', () => {
    expect(template.validate(template.example)).toEqual([]);
  });

  it('reports slot errors under data with a path', () => {
    const issues = template.validate({});
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) expect(issue.path.startsWith('data')).toBe(true);
  });

  for (const layout of template.layouts) {
    describe.each(CANVASES)(`${layout} at %s`, (canvas) => {
      const visual = visualOf(template.id, template.example, layout);
      const size = canvasSize(canvas);
      const settled = frameAt(visual, SETTLE_AT_MS + 100, canvas);

      it('validates and draws', () => {
        expect(validateVisual(visual, { size })).toEqual([]);
        expect(settled.items.length).toBeGreaterThan(0);
      });

      it('keeps text at least 4% of the frame height and inside the safe area', () => {
        const safe = safeBox(size);
        for (const item of settled.items) {
          if (item.kind !== 'text') continue;
          expect(item.font.sizePx).toBeGreaterThanOrEqual(Math.ceil(size.height * 0.04));
          expect(boxContains(safe, textBox(item)), `"${item.text}"`).toBe(true);
        }
      });

      it('uses only theme tokens or #rrggbbaa colours and finite numbers', () => {
        for (const item of settled.items) {
          for (const color of colorsOf(item)) expect(isDisplayColor(color)).toBe(true);
          expect(JSON.stringify(item)).not.toMatch(/NaN|Infinity|null/u);
        }
      });

      it('is pure: the same input gives the same frame', () => {
        expect(frameAt(visual, 1500, canvas)).toEqual(frameAt(visual, 1500, canvas));
      });
    });
  }

  describe('motion', () => {
    const visual = visualOf(template.id, template.example);
    const opacity = (atMs: number): number =>
      Math.max(...frameAt(visual, atMs).items.map((item) => item.opacity ?? 1));

    it('draws nothing before it starts or after it ends', () => {
      expect(frameAt(visual, range.startMs - 1).items).toEqual([]);
      expect(frameAt(visual, range.endMs).items).toEqual([]);
    });

    it('fades in over the 300–500 ms entry with ease-out, never overshooting', () => {
      const early = opacity(range.startMs + ENTRY_MS / 4);
      expect(early).toBeGreaterThan(0.25);
      expect(early).toBeLessThan(1);
      expect(opacity(range.startMs + ENTRY_MS)).toBe(1);
      for (let t = range.startMs; t < range.endMs; t += 40)
        expect(opacity(t)).toBeLessThanOrEqual(1);
    });

    it('fades out before it ends', () => {
      expect(opacity(range.endMs - 50)).toBeLessThan(0.5);
    });
  });
});

describe('the colour rule', () => {
  it('accepts every theme token, including win and lose, and #rrggbbaa', () => {
    for (const token of ['accent', 'neutral', 'text', 'background', 'win', 'lose', '#2FD06AFF']) {
      expect(isDisplayColor(token), token).toBe(true);
    }
    expect(isDisplayColor('green')).toBe(false);
  });
});
