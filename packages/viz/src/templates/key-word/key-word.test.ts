import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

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
});
