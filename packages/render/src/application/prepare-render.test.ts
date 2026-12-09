import { readFileSync } from 'node:fs';
import type { EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { captionEvents } from '../domain/caption-frame.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import { issuesToError, prepareRender } from './prepare-render.js';

const DIR = new URL('../../test/fixtures/static-style/billboard-fixture/', import.meta.url);
const readJson = (name: string): unknown => JSON.parse(readFileSync(new URL(name, DIR), 'utf8'));
const style: StyleFiles = {
  id: 'billboard-fixture',
  template: readJson('template.json'),
  slotSchema: readJson('slots.schema.json'),
};
const { plan, analysis } = billboardExample();

function withPlan(change: Partial<EditPlan>): EditPlan {
  return { ...plan, ...change };
}

describe('prepareRender', () => {
  it('schedules one cue per featured word with its filled template', () => {
    const result = prepareRender(plan, analysis, style);
    if (!result.ok) throw new Error(result.error.message);
    const { cues, issues, maskReady } = result.value;
    expect(cues.map((cue) => cue.key)).toEqual([
      'featured/f-nobody',
      'featured/f-store',
      'featured/f-orders',
    ]);
    expect(JSON.stringify(cues[1]?.lottie)).toContain('"t":"store"');
    expect(issues).toEqual([]);
    expect(maskReady).toBe(true);
  });

  it('builds caption units from the kept words', () => {
    const result = prepareRender(plan, analysis, style);
    if (!result.ok) throw new Error(result.error.message);
    const { captionUnits, timeline } = result.value;
    expect(captionUnits.flatMap((unit) => unit.words)).toEqual(timeline.words.map((w) => w.i));
    expect(captionEvents(captionUnits, { num: 30000, den: 1001 })[0]).toMatchObject({
      word: 0,
      text: 'Nobody',
    });
  });

  it('has no captions when they are turned off', () => {
    const off = withPlan({ captions: { ...plan.captions, enabled: false } });
    const result = prepareRender(off, analysis, style);
    expect(result.ok && result.value.captionUnits).toEqual([]);
  });

  it('has no captions when every word is cut', () => {
    const everything = withPlan({
      cuts: [{ id: 'all', range: { startMs: 0, endMs: 9000 }, reason: 'manual' }],
      style: { id: 'billboard-fixture', slots: { featured: [] } },
    });
    const result = prepareRender(everything, analysis, style);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.captionUnits).toEqual([]);
    expect(result.value.cues).toEqual([]);
  });

  it('fails with FEATURED_WORD_CUT when a featured word is inside a cut', () => {
    const cut = withPlan({
      cuts: [
        ...plan.cuts,
        { id: 'cut-store', range: { startMs: 2300, endMs: 2800 }, reason: 'manual' },
      ],
    });
    const result = prepareRender(cut, analysis, style);
    expect(result.ok ? undefined : result.error.code).toBe('FEATURED_WORD_CUT');
  });

  it('warns MASK_UNAVAILABLE and skips the mask when analyze has none', () => {
    const noMask = { ...analysis, masks: { person: 'unavailable' as const } };
    const result = prepareRender(plan, noMask, style);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.maskReady).toBe(false);
    expect(result.value.issues.map((issue) => issue.code)).toEqual(['MASK_UNAVAILABLE']);
  });

  it('fails with TEMPLATE_INVALID for a broken template or missing markers', () => {
    const broken = prepareRender(plan, analysis, { ...style, template: { nm: 'x' } });
    expect(broken.ok ? undefined : broken.error.code).toBe('TEMPLATE_INVALID');
    const template = { ...(style.template as object), markers: [] };
    const noMarkers = prepareRender(plan, analysis, { ...style, template });
    expect(noMarkers.ok ? undefined : noMarkers.error.code).toBe('TEMPLATE_INVALID');
  });
});

describe('issuesToError', () => {
  it('keeps the first code, the path and the hint, and counts the rest', () => {
    const error = issuesToError([
      { severity: 'error', code: 'A', path: 'x.y', message: 'Bad.', hint: 'Fix it.' },
      { severity: 'error', code: 'B', path: '', message: 'Worse.' },
    ]);
    expect(error).toEqual({
      code: 'A',
      message: 'Bad. at x.y (and 1 more problems)',
      hint: 'Fix it.',
    });
    expect(issuesToError([])).toBeUndefined();
  });

  describe('translation segments', () => {
    const segments = [
      { startWord: 3, endWord: 5, text: 'Teen' },
      { startWord: 0, endWord: 2, text: 'Ek' },
    ];
    const translated = (extra: object = {}, captions: object = {}) =>
      withPlan({
        captions: {
          ...plan.captions,
          translation: { lang: 'hi', segments, ...extra },
          ...captions,
        },
      });

    it('passes the segments sorted by startWord and breaks units at their boundaries', () => {
      const result = prepareRender(translated(), analysis, style);
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.translationSegments.map((s) => s.startWord)).toEqual([0, 3]);
      const plain = prepareRender(plan, analysis, style);
      const crossing = (units: readonly { words: readonly number[] }[]) =>
        units.some((u) => u.words.includes(2) && u.words.includes(3));
      expect(crossing(result.value.captionUnits)).toBe(false);
      expect(plain.ok && plain.value.translationSegments).toEqual([]);
    });

    it('draws nothing extra when show is false or captions are off', () => {
      const plain = prepareRender(plan, analysis, style);
      const hidden = prepareRender(translated({ show: false }), analysis, style);
      const off = prepareRender(translated({}, { enabled: false }), analysis, style);
      if (!plain.ok || !hidden.ok || !off.ok) throw new Error('prepare failed');
      expect(hidden.value.translationSegments).toEqual([]);
      expect(hidden.value.captionUnits).toEqual(plain.value.captionUnits);
      expect(off.value.translationSegments).toEqual([]);
    });
  });
});
