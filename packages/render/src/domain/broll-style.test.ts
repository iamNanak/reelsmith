import { describe, expect, it } from 'vitest';
import { BROLL_STYLE_DEFAULTS, parseBrollStyle } from './broll-style.js';

const ctx = { styleId: 'mural' };

/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any */
type Json = any;

function valid(): Record<string, unknown> {
  return {
    defaultTransition: 'fade',
    transitions: {
      none: { label: 'None', durationMs: 0, minMs: 0, easing: [0, 0, 1, 1], sound: 'none' },
      fade: {
        label: 'Fade',
        durationMs: 250,
        minMs: 120,
        easing: [0.4, 0, 0.2, 1],
        from: { opacity: 0 },
        sound: 'none',
      },
      slide: {
        label: 'Slide',
        durationMs: 320,
        minMs: 160,
        easing: [0.2, 0.8, 0.2, 1],
        from: { xPct: 100 },
        sound: 'whoosh',
        leadMs: 120,
        gainDb: -10,
      },
    },
    card: {
      boxes: { '9:16': { widthPx: 900, heightPx: 1100 } },
      radiusPx: 36,
      frame: { color: '#FFFFFF', widthPx: 8 },
      dimOpacity: 0.55,
    },
    overlay: { widthPx: 420, heightPx: 420, marginPx: 48, radiusPx: 28, align: 'right' },
    fit: { blurPx: 48, darken: 0.35 },
    note: 'ignored',
  };
}

function problem(change: (json: Json) => void) {
  const json = valid();
  change(json);
  const result = parseBrollStyle(json, ctx);
  if (result.ok) throw new Error('expected an error');
  return result.error;
}

describe('parseBrollStyle', () => {
  it('fills identity for missing from/to keys and leadMs 0, gainDb -8', () => {
    const result = parseBrollStyle(valid(), ctx);
    if (!result.ok) throw new Error(result.error.message);
    const { fade, slide } = result.value.transitions;
    expect(fade?.from).toEqual({ opacity: 0, xPct: 0, yPct: 0, scale: 1 });
    expect(fade?.to).toEqual({ opacity: 1, xPct: 0, yPct: 0, scale: 1 });
    expect(fade).toMatchObject({ leadMs: 0, gainDb: -8 });
    expect(slide).toMatchObject({ leadMs: 120, gainDb: -10 });
    expect(slide?.from.xPct).toBe(100);
    expect(result.value.guide).toBeUndefined();
  });

  it('has neutral built-in defaults: none and fade', () => {
    expect(Object.keys(BROLL_STYLE_DEFAULTS.transitions)).toEqual(['none', 'fade']);
    expect(BROLL_STYLE_DEFAULTS.transitions.fade).toMatchObject({ durationMs: 200, minMs: 100 });
    expect(BROLL_STYLE_DEFAULTS.card.boxes['9:16']).toEqual({ widthPx: 864, heightPx: 1080 });
  });

  it('rejects an unknown key with a did-you-mean', () => {
    const error = problem((j) => (j.fit.blurPix = 1));
    expect(error).toMatchObject({ code: 'BROLL_STYLE_INVALID' });
    expect(error.message).toContain('fit.blurPix');
  });

  it('rejects a bad value with the field path', () => {
    const cases: [string, (j: Json) => void][] = [
      ['defaultTransition', (j) => (j.defaultTransition = 'wipe')],
      ['transitions.fade.easing', (j) => (j.transitions.fade.easing = [1.2, 0, 0.2, 1])],
      ['transitions.fade.minMs', (j) => (j.transitions.fade.minMs = 300)],
      ['card.boxes', (j) => (j.card.boxes = { '16:9': { widthPx: 1, heightPx: 1 } })],
      ['card.dimOpacity', (j) => (j.card.dimOpacity = 1.5)],
      ['card.frame.color', (j) => (j.card.frame.color = 'red')],
    ];
    for (const [path, change] of cases) {
      const error = problem(change);
      expect(error.code).toBe('BROLL_STYLE_INVALID');
      expect(error.message).toContain(path);
    }
  });
});
