import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HookCue } from '../src/domain/hook-cue.js';
import { fillHook, type HookFillInput } from '../src/domain/hook-fill.js';
import { isObject, objectsIn, type JsonObject } from '../src/domain/lottie-json.js';
import { graphemeCount } from '../src/domain/scripts.js';
import type { MeasureCueText } from '../src/domain/text-fit.js';

const PILLS = new URL('./fixtures/static-style/presets-fixture/hooks/pills.json', import.meta.url);
const template: unknown = JSON.parse(readFileSync(PILLS, 'utf8'));

/** Fake shaping: every grapheme (space included) is 0.5 × size wide. */
const measure: MeasureCueText = ({ text, sizePx }) => graphemeCount(text) * sizePx * 0.5;

const HOOK: HookCue = {
  preset: 'pills',
  text: '3 mistakes I made as a new runner',
  palette: 'white',
  colors: { plate: '#FFFFFF', text: '#111111' },
  position: 'auto',
  positions: [{ name: 'upper', y: 520 }],
  captions: 'hide',
  maxLines: 3,
  lineStepPx: 132,
};

function fill(patch: Partial<HookFillInput> = {}) {
  const result = fillHook({
    hook: HOOK,
    template,
    lottie: template,
    measure,
    minTextPx: 77,
    ...patch,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function layer(lottie: unknown, name: string): JsonObject {
  const found = objectsIn(isObject(lottie) ? lottie.layers : []).find((item) => item.nm === name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
}

function doc(lottie: unknown, name: string): JsonObject {
  const text = layer(lottie, name).t as { d: { k: { s: JsonObject }[] } };
  const first = text.d.k[0];
  if (first === undefined) throw new Error('no document');
  return first.s;
}

/** The plate rectangle's [w, h] of a box: layer. */
function plateSize(lottie: unknown, name: string): unknown {
  const shapes = layer(lottie, name).shapes as { it: { ty: string; s?: { k: unknown } }[] }[];
  return shapes[0]?.it.find((item) => item.ty === 'rc')?.s?.k;
}

function opacity(lottie: unknown, name: string): unknown {
  return (layer(lottie, name).ks as { o?: { k: unknown } }).o?.k;
}

describe('fillHook on the stand-in pills preset', () => {
  // Designed 96 px → 48 px a grapheme; placeholder "LINE 1" = 288 px; plate 720 → padding 432.
  it('fills two balanced lines, empties the third and keeps the designed size', () => {
    const { lottie, lines, issues } = fill();
    expect(lines.lines).toEqual(['3 mistakes I made', 'as a new runner']);
    expect(lines.sizePx).toBe(96);
    expect(doc(lottie, 'slot:line-1')).toMatchObject({ t: '3 mistakes I made', s: 96 });
    expect(doc(lottie, 'slot:line-2')).toMatchObject({ t: 'as a new runner', s: 96 });
    expect(doc(lottie, 'slot:line-3').t).toBe('');
    expect(issues).toEqual([]);
  });

  it('sizes each used plate to its line plus the designed padding, hides unused plates', () => {
    const { lottie } = fill();
    expect(plateSize(lottie, 'box:line-1')).toEqual([17 * 48 + 432, 124]);
    expect(plateSize(lottie, 'box:line-2')).toEqual([15 * 48 + 432, 124]);
    expect(opacity(lottie, 'box:line-3')).toBe(0);
    expect(opacity(lottie, 'box:line-1')).not.toBe(0);
  });

  /** box:line-2 turned into one plate behind all 3 lines (centre y 960, 2 × 132 + 124 tall). */
  function blockTemplate(): unknown {
    const block = structuredClone(template);
    const plate = layer(block, 'box:line-2');
    plate.nm = 'box:block';
    const shapes = plate.shapes as { it: { ty: string; s?: { k: number[] } }[] }[];
    const rect = shapes[0]?.it.find((item) => item.ty === 'rc');
    if (rect?.s !== undefined) rect.s.k = [720, 2 * 132 + 124];
    return block;
  }

  function plateCentre(lottie: unknown, name: string): unknown {
    const shapes = layer(lottie, name).shapes as { it: { ty: string; p?: { k: unknown } }[] }[];
    return shapes[0]?.it.find((item) => item.ty === 'rc')?.p?.k;
  }

  it('sizes a box:block plate to the widest line and trims unused lines from its bottom', () => {
    const block = blockTemplate();
    const { lottie } = fill({ template: block, lottie: block });
    // 2 of 3 lines used: one line step (132) shorter, centre 66 higher (on the 2 used lines).
    expect(plateSize(lottie, 'box:block')).toEqual([17 * 48 + 432, 132 + 124]);
    expect(plateCentre(lottie, 'box:block')).toEqual([0, -66]);
  });

  it('keeps a box:block plate at its designed height when every line is used', () => {
    const block = blockTemplate();
    const text = 'Why nobody\ntells you this\nabout sleep';
    const { lottie } = fill({ template: block, lottie: block, hook: { ...HOOK, text } });
    expect(plateSize(lottie, 'box:block')).toEqual([14 * 48 + 432, 2 * 132 + 124]);
    expect(plateCentre(lottie, 'box:block')).toEqual([0, 0]);
  });

  it('shrinks every line to one shared size, with line height in proportion', () => {
    const text = 'Donaudampfschifffahrtskapitän';
    const { lottie, lines } = fill({ hook: { ...HOOK, text } });
    expect(lines.lines).toEqual([text]);
    expect(lines.sizePx).toBeLessThan(96);
    for (const name of ['slot:line-1', 'slot:line-2', 'slot:line-3']) {
      expect(doc(lottie, name).s).toBe(lines.sizePx);
      expect(doc(lottie, name).lh).toBeCloseTo((115 * lines.sizePx) / 96, 9);
    }
  });

  it('warns HOOK_TEXT_OVERFLOW when even the floor is too wide', () => {
    const text = 'Donaudampfschifffahrtsgesellschaftskapitän';
    expect(fill({ hook: { ...HOOK, text } }).issues.map((issue) => issue.code)).toEqual([
      'HOOK_TEXT_OVERFLOW',
    ]);
  });

  it('does not change the template it was given', () => {
    const before = JSON.stringify(template);
    fill();
    expect(JSON.stringify(template)).toBe(before);
  });

  it('is a TEMPLATE_INVALID error when slot:line-1 has no text style', () => {
    const result = fillHook({
      hook: HOOK,
      template,
      lottie: { layers: [] },
      measure,
      minTextPx: 77,
    });
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
  });
});
