import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { motionTiming } from '../../domain/motion-timing.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const QUERY = 'best AI agent for coding';
const SUGGESTIONS = ['best AI agent for coding free', 'best AI agent for coding 2026'];
const visual = visualOf('search-bar', { query: QUERY, suggestions: SUGGESTIONS });
const TYPING_MS = 1700;
const itemInMs = motionTiming('overlay-graphic').itemInMs;
const DONE_MS = SETTLE_AT_MS + 3 * itemInMs;

/** Drawn lines regrouped into the query and each suggestion (wrapped lines joined by a space). */
function shownText(ms: number): string[] {
  const expected = [QUERY, ...SUGGESTIONS];
  const groups: string[] = [];
  let current = '';
  for (const line of texts(frameAt(visual, ms))) {
    current = current === '' ? line : `${current} ${line}`;
    if (current === expected[groups.length]) {
      groups.push(current);
      current = '';
    }
  }
  return current === '' ? groups : [...groups, current];
}

describe('search-bar', () => {
  it('types the query by the stressed word', () => {
    const shown = texts(frameAt(visual, TYPING_MS)).join(' ');
    expect(QUERY.startsWith(shown)).toBe(true);
    expect(shown.length).toBeLessThan(QUERY.length);
    expect(shownText(SETTLE_AT_MS)).toEqual([QUERY]);
  });

  it('shows the caret only while typing', () => {
    const caret = (ms: number) =>
      ofKind(frameAt(visual, ms), 'rect').filter((r) => r.fill === '#1a73e8ff');
    expect(caret(TYPING_MS)).toHaveLength(1);
    expect(caret(DONE_MS)).toHaveLength(0);
  });

  it('suggestions appear only after the query is typed', () => {
    expect(shownText(TYPING_MS)).toHaveLength(1);
    expect(shownText(SETTLE_AT_MS)).toEqual([QUERY]);
    expect(shownText(DONE_MS)).toEqual([QUERY, ...SUGGESTIONS]);
  });

  it('the first suggestion gets the accent row', () => {
    const accent = ofKind(frameAt(visual, DONE_MS), 'rect').filter((r) => r.fill === 'accent');
    expect(accent).toHaveLength(1);
    expect(accent[0]?.opacity).toBeCloseTo(0.2);
    const bar = ofKind(frameAt(visual, DONE_MS), 'rect')[1];
    expect(accent[0]?.y ?? 0).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
  });

  it('no suggestions draws only the bar', () => {
    const plain = visualOf('search-bar', { query: QUERY });
    const list = frameAt(plain, DONE_MS);
    expect(ofKind(list, 'rect').slice(1)).toHaveLength(1);
    expect(texts(list).join(' ')).toBe(QUERY);
  });

  it('allows at most 3 suggestions', () => {
    const four = visualOf('search-bar', { query: 'a', suggestions: ['a', 'b', 'c', 'd'] });
    expect(validateVisual(four)[0]).toMatchObject({
      code: 'SLOT_INVALID',
      message: 'at most 3 suggestions',
    });
  });

  it('a 60-character query stays inside the bar on 16:9 and split without TEXT_TOO_LONG', () => {
    const long = 'how do i turn one raw phone clip into a finished vertical reel'.slice(0, 60);
    for (const layout of ['full-screen', 'split'] as const) {
      const v = visualOf('search-bar', { query: long }, layout);
      expect(validateVisual(v).map((i) => i.code)).not.toContain('TEXT_TOO_LONG');
      const list = frameAt(v, DONE_MS, '16:9');
      const bar = ofKind(list, 'rect')[1];
      for (const item of ofKind(list, 'text')) {
        expect(item.x).toBeGreaterThanOrEqual(bar?.x ?? 0);
        expect(item.x).toBeLessThan((bar?.x ?? 0) + (bar?.width ?? 0));
      }
    }
  });

  it('names no brand', () => {
    expect(texts(frameAt(visual, DONE_MS)).join(' ')).not.toMatch(/google/iu);
  });
});
