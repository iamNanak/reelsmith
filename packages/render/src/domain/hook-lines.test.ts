import { describe, expect, it } from 'vitest';
import { breakHookLines, type HookLinesInput } from './hook-lines.js';
import { graphemeCount } from './scripts.js';
import type { MeasureCueText } from './text-fit.js';

/** Fake shaping: every grapheme (space included) is 0.5 × size wide. */
const measure: MeasureCueText = ({ text, sizePx }) => graphemeCount(text) * sizePx * 0.5;

/** Designed 100 px → 50 px per grapheme, so a 900 px card holds 18 graphemes a line. */
function hook(text: string, patch: Partial<HookLinesInput> = {}) {
  const result = breakHookLines({
    text,
    maxLines: 3,
    fitWidthPx: 900,
    designedPx: 100,
    floorPx: 77,
    uppercase: true,
    fontName: 'stand-in',
    measure,
    ...patch,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('breakHookLines: line count', () => {
  it('keeps one word on one line at the designed size, never grown', () => {
    expect(hook('WAIT')).toEqual({ lines: ['WAIT'], sizePx: 100, widthsPx: [200], issues: [] });
  });

  it('uses one line when the whole text fits', () => {
    expect(hook('STOP SCROLLING').lines).toEqual(['STOP SCROLLING']);
  });

  it('uses two lines when one is too wide', () => {
    const result = hook('3 MISTAKES I MADE AS A NEW RUNNER');
    expect(result.lines).toEqual(['3 MISTAKES I MADE', 'AS A NEW RUNNER']);
    expect(result.sizePx).toBe(100);
    expect(result.widthsPx).toEqual([850, 750]);
  });

  it('uses three lines when two are too wide', () => {
    const result = hook('WHY NOBODY TELLS YOU THIS ABOUT RUNNING SHOES');
    expect(result.lines).toEqual(['WHY NOBODY TELLS', 'YOU THIS ABOUT', 'RUNNING SHOES']);
    expect(result.sizePx).toBe(100);
    expect(result.issues).toEqual([]);
  });
});

describe('breakHookLines: balanced breaks', () => {
  it('prefers the balanced break over the greedy one', () => {
    // 22 graphemes a line: greedy would give "3 MISTAKES I MADE AS A / NEW RUNNER".
    const result = hook('3 MISTAKES I MADE AS A NEW RUNNER', { fitWidthPx: 1100 });
    expect(result.lines).toEqual(['3 MISTAKES I MADE', 'AS A NEW RUNNER']);
  });

  it('balances three lines', () => {
    const result = hook('ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE', { fitWidthPx: 800 });
    expect(result.lines).toEqual(['ONE TWO THREE', 'FOUR FIVE SIX', 'SEVEN EIGHT NINE']);
  });
});

describe('breakHookLines: shrinking', () => {
  it('shrinks all lines together to one size when nothing fits at the designed size', () => {
    const result = hook('UNBELIEVABLE TRANSFORMATIONS HAPPENING EVERYWHERE');
    // No layout fits 18 graphemes a line; the best widest line is 20 graphemes, so 90 px.
    expect(result.lines).toEqual(['UNBELIEVABLE', 'TRANSFORMATIONS', 'HAPPENING EVERYWHERE']);
    expect(result.sizePx).toBe(90);
    expect(Math.max(...result.widthsPx)).toBeLessThanOrEqual(900);
    expect(result.widthsPx).toEqual(result.lines.map((line) => line.length * result.sizePx * 0.5));
    expect(result.issues).toEqual([]);
  });

  it('shrinks one very long word without breaking it', () => {
    const result = hook('Donaudampfschifffahrt');
    expect(result.lines).toEqual(['Donaudampfschifffahrt']);
    expect(result.sizePx).toBeCloseTo(85.71, 2);
    expect(result.issues).toEqual([]);
  });

  it('stops at the floor and warns when still too wide', () => {
    const result = hook('Donaudampfschifffahrtsgesellschaftskapitän');
    expect(result.lines).toEqual(['Donaudampfschifffahrtsgesellschaftskapitän']);
    expect(result.sizePx).toBe(77);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'HOOK_TEXT_OVERFLOW',
        path: 'style.slots.hook.text',
      }),
    ]);
  });

  it('reports issues at the given path', () => {
    const result = hook('Donaudampfschifffahrtsgesellschaftskapitän', { path: 'x.y' });
    expect(result.issues[0]?.path).toBe('x.y');
  });
});

describe('breakHookLines: drawn text', () => {
  it('measures upper-cased text as drawn (ß → SS) but returns the text as written', () => {
    // "Straße" is 6 graphemes, "STRASSE" 7: 300 px fits, 350 px does not.
    const upper = hook('Straße', { fitWidthPx: 320 });
    expect(upper.lines).toEqual(['Straße']);
    expect(upper.sizePx).toBeLessThan(100);
    expect(upper.widthsPx[0]).toBeLessThanOrEqual(320);
    expect(hook('Straße', { fitWidthPx: 320, uppercase: false }).sizePx).toBe(100);
  });

  it('adds tracking per grapheme', () => {
    expect(hook('WAIT', { trackingEm: 0.1 }).widthsPx).toEqual([240]);
  });

  it('passes the font name to the measurer', () => {
    const fonts: string[] = [];
    const spy: MeasureCueText = (request) => {
      fonts.push(request.fontName);
      return 10;
    };
    hook('WAIT', { measure: spy });
    expect(new Set(fonts)).toEqual(new Set(['stand-in']));
  });
});

describe('breakHookLines: forced breaks', () => {
  it('keeps a forced break even when one line would fit', () => {
    expect(hook('WAIT\nWHAT').lines).toEqual(['WAIT', 'WHAT']);
  });

  it('may still split a forced line when lines remain', () => {
    const result = hook('HEY\n3 MISTAKES I MADE AS A NEW RUNNER');
    expect(result.lines).toEqual(['HEY', '3 MISTAKES I MADE', 'AS A NEW RUNNER']);
  });

  it('ignores blank forced lines and extra spaces', () => {
    expect(hook('  WAIT \r\n\r\n  WHAT  ').lines).toEqual(['WAIT', 'WHAT']);
  });

  it('rejects more forced lines than the card holds', () => {
    const result = breakHookLines({
      text: 'A\nB\nC\nD',
      maxLines: 3,
      fitWidthPx: 900,
      designedPx: 100,
      floorPx: 77,
      uppercase: false,
      fontName: 'stand-in',
      measure,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatchObject({ severity: 'error', code: 'HOOK_TEXT_TOO_LONG' });
    }
  });

  it('is deterministic', () => {
    const text = 'THE ONE HABIT THAT CHANGED MY MORNINGS';
    expect(hook(text)).toEqual(hook(text));
  });
});
