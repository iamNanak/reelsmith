import { canvasSize, type TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualFrame } from '../../application/visual-frame.js';
import { contentBox } from '../../domain/safe-area.js';
import { lineHeight } from '../../domain/text-fit.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

type Layout = 'lower-plate' | 'full-screen' | 'split' | 'face-circle';
const list = (data: Record<string, unknown>, layout: Layout = 'lower-plate') =>
  visualOf('short-list', data, layout);
const visual = list({ items: ['Hook fast', 'Cut pauses', 'Ask a question'] });

describe('short-list', () => {
  it('builds in one item at a time and has every item in by the stressed word', () => {
    expect(texts(frameAt(visual, 1000))).toEqual(['Hook fast']);
    const settled = frameAt(visual, SETTLE_AT_MS);
    expect(texts(settled)).toEqual(['Hook fast', 'Cut pauses', 'Ask a question']);
    expect(ofKind(settled, 'text').every((t) => (t.opacity ?? 1) === 1)).toBe(true);
  });

  it('highlights the newest item only', () => {
    expect(ofKind(frameAt(visual, 1000), 'path').map((p) => p.fill)).toEqual(['accent']);
    expect(ofKind(frameAt(visual, SETTLE_AT_MS), 'path').map((p) => p.fill)).toEqual([
      'neutral',
      'neutral',
      'accent',
    ]);
  });

  it('fits a lower plate with a title and three items on 9:16', () => {
    const titled = list({ title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask'] });
    expect(validateVisual(titled)).toEqual([]);
    expect(validateVisual(titled, { size: canvasSize('16:9') })).toEqual([]);
  });

  it('reports too many long items for a lower plate', () => {
    const long = list({
      title: 'What works',
      items: [
        'Write a hook in one second',
        'Cut every pause you can find',
        'Ask a question at the end',
      ],
    });
    expect(validateVisual(long).map((i) => i.code)).toContain('TOO_DENSE');
    expect(validateVisual(list(long.data, 'full-screen'))).toEqual([]);
  });

  it('allows 2 to 4 short items', () => {
    expect(validateVisual(list({ items: ['One'] }))[0]?.message).toBe(
      'needs at least 2 items (use key-word for one)',
    );
    const five = ['a', 'b', 'c', 'd', 'e'];
    expect(validateVisual(list({ items: five }))[0]).toMatchObject({
      path: 'data.items',
      message: 'at most 4 items fit beside the speaker',
    });
    const long = validateVisual(list({ items: ['a', 'x'.repeat(29)] }))[0];
    expect(long?.path).toBe('data.items[1]');
    const longObject = validateVisual(list({ items: ['a', { text: 'x'.repeat(28) }] }));
    expect(longObject.map((i) => [i.code, i.path])).toEqual([
      ['TEXT_TOO_LONG', 'data.items[1].text'],
    ]);
  });

  it('draws items much bigger on a full-screen cover than on a lower plate', () => {
    const size = (layout: Layout) =>
      ofKind(frameAt(list(visual.data, layout), SETTLE_AT_MS), 'text')[0]?.font.sizePx ?? 0;
    expect(size('full-screen')).toBeGreaterThanOrEqual(size('lower-plate') * 2);
    const bullets = ofKind(frameAt(list(visual.data, 'full-screen'), SETTLE_AT_MS), 'path');
    const plateBullets = ofKind(frameAt(visual, SETTLE_AT_MS), 'path');
    expect(bullets[0]?.d.length).toBeGreaterThan(0);
    expect(bullets[0]?.d).not.toBe(plateBullets[0]?.d);
  });

  it('treats a face-circle board as a cover: items much bigger than on a lower plate', () => {
    const size = (layout: Layout) =>
      ofKind(frameAt(list(visual.data, layout), SETTLE_AT_MS), 'text')[0]?.font.sizePx ?? 0;
    // The board is shorter than a full-screen box, so a little under the full-screen 2x.
    expect(size('face-circle')).toBeGreaterThanOrEqual(size('lower-plate') * 1.5);
  });

  it('centres the list in the box on a full-screen cover', () => {
    const box = contentBox('full-screen', canvasSize('9:16'));
    const text = ofKind(frameAt(list(visual.data, 'full-screen'), SETTLE_AT_MS), 'text');
    const top = text[0]?.y ?? 0;
    const last = text.at(-1);
    const bottom = (last?.y ?? 0) + lineHeight(last?.font.sizePx ?? 0);
    expect(Math.abs(top - box.y - (box.y + box.height - bottom))).toBeLessThanOrEqual(2);
  });

  it('shows each item as its first word is spoken', () => {
    const spoken = 'so you hook them then cut the pauses and ask why'.split(' ');
    const words: TimelineWord[] = spoken.map((text, i) => {
      const range = { startMs: 1000 + i * 300, endMs: 1260 + i * 300 };
      return { i, text, emphasis: false, source: range, output: range };
    });
    const at = (atMs: number) =>
      texts(
        visualFrame({
          visual: { ...visual, anchor: { startWord: 0, endWord: spoken.length - 1 } },
          theme: { id: 'test' },
          size: canvasSize('9:16'),
          atMs,
          window: { startMs: 1000, endMs: 1000 + spoken.length * 300 - 40 },
          words,
        }),
      );
    // "cut" starts at 2500 ms and "ask" at 3700 ms.
    expect(at(2499)).toEqual(['Hook fast']);
    expect(at(2600)).toEqual(['Hook fast', 'Cut pauses']);
    expect(at(3699)).toEqual(['Hook fast', 'Cut pauses']);
    expect(at(3800)).toEqual(['Hook fast', 'Cut pauses', 'Ask a question']);
  });

  it('sets every item at one size on a cover, however long each is', () => {
    const list = visualOf('short-list', {
      items: ['continuity slip', 'light that shifts between', 'lens that changes character'],
    });
    const sizes = ofKind(frameAt(list, SETTLE_AT_MS), 'text').map((t) => t.font.sizePx);
    expect(new Set(sizes).size).toBe(1);
  });
});
