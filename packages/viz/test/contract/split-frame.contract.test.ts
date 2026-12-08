import { splitRow, canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { itemBox } from '../../src/domain/item-box.js';
import { frameAt, ofKind, visualOf, WINDOW } from '../support/frames.js';

const counter = (layout: 'split' | 'full-screen') =>
  visualOf('stat-counter', { value: 42, label: 'orders a day' }, layout);

describe('split visuals', () => {
  it('fill the top half with an opaque panel and a seam, drawn fully from the first frame', () => {
    const list = frameAt(counter('split'), WINDOW.startMs);
    const [panel, seam] = ofKind(list, 'rect');
    expect(panel).toMatchObject({ x: 0, y: 0, width: 1080, height: 960, fill: 'background' });
    expect(panel?.opacity ?? 1).toBe(1);
    expect(seam).toMatchObject({ y: 958, height: 4, fill: 'accent' });
    for (const item of list.items) {
      const box = itemBox(item);
      if (box !== undefined) expect(box.y + box.height).toBeLessThanOrEqual(962);
    }
  });

  it('cut in and out on the words: nothing before or at the end, unlike full-screen', () => {
    expect(frameAt(counter('split'), WINDOW.startMs - 100).items).toEqual([]);
    expect(frameAt(counter('split'), WINDOW.endMs).items).toEqual([]);
    expect(frameAt(counter('full-screen'), WINDOW.endMs).items).not.toEqual([]);
  });

  it('splits 1:1 at row 540', () => {
    const [panel] = ofKind(frameAt(counter('split'), WINDOW.startMs + 200, '1:1'), 'rect');
    expect(panel?.height).toBe(splitRow(canvasSize('1:1')));
  });

  it('show full-screen on a canvas that cannot split', () => {
    const at = WINDOW.startMs + 500;
    expect(frameAt(counter('split'), at, '16:9')).toEqual(
      frameAt(counter('full-screen'), at, '16:9'),
    );
  });
});
