import { readFileSync } from 'node:fs';
import type { EditPlan, Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { holdSplitsForHook, MOTION_FAMILIES, setUpVisuals } from './visual-setup.js';

const { plan, timeline } = billboardExample();
const frames = () => ({ items: [] });

function visual(id: string, startWord: number, overrides: Partial<Visual> = {}): Visual {
  return {
    id,
    template: 'counter',
    anchor: { startWord, endWord: startWord },
    layout: 'lower-plate',
    data: { value: 100 },
    theme: 'style-default',
    ...overrides,
  };
}

const withVisuals = (visuals: Visual[]): EditPlan => ({ ...plan, visuals });

describe('setUpVisuals', () => {
  it('does nothing without visuals', () => {
    expect(setUpVisuals(plan, timeline, frames)).toEqual({ visuals: [], issues: [] });
  });

  it('skips every visual with VISUALS_UNAVAILABLE when no engine is wired', () => {
    const setup = setUpVisuals(withVisuals([visual('v1', 1)]), timeline, undefined);
    expect(setup.visuals).toEqual([]);
    expect(setup.issues.map((issue) => issue.code)).toEqual(['VISUALS_UNAVAILABLE']);
  });

  it('places each visual on its words, in output order, with the next one as its exit', () => {
    const setup = setUpVisuals(
      withVisuals([visual('late', 5), visual('early', 1)]),
      timeline,
      frames,
    );
    expect(setup.visuals.map((item) => [item.visual.id, item.window, item.exitByMs])).toEqual([
      ['early', { startMs: 800, endMs: 1050 }, 1850],
      ['late', { startMs: 1850, endMs: 2200 }, undefined],
    ]);
    expect(setup.visuals[0]?.words.map((word) => word.text)).toEqual(['tells']);
    expect(setup.visuals[0]?.theme.colors.accent).toBe('#FFD600FF');
  });

  it('uses the default theme for an unknown one, with a warning', () => {
    const setup = setUpVisuals(withVisuals([visual('v1', 1, { theme: 'neon' })]), timeline, frames);
    expect(setup.visuals[0]?.theme.id).toBe('style-default');
    expect(setup.issues).toMatchObject([
      { severity: 'warning', code: 'VISUAL_THEME_UNKNOWN', path: 'visuals[0].theme' },
    ]);
  });

  it('reads the reel motion family from the style slots onto every visual', () => {
    const styled = {
      ...withVisuals([visual('v1', 1)]),
      style: { ...plan.style, slots: { motion: { family: 'slide' } } },
    };
    const setup = setUpVisuals(styled, timeline, frames);
    expect(setup.visuals[0]?.family).toBe('slide');
  });

  it('leaves the family out when the slots set none, or an unknown one', () => {
    expect(
      setUpVisuals(withVisuals([visual('v1', 1)]), timeline, frames).visuals[0],
    ).not.toHaveProperty('family');
    const odd = {
      ...withVisuals([visual('v1', 1)]),
      style: { ...plan.style, slots: { motion: { family: 'bouncy' } } },
    };
    expect(setUpVisuals(odd, timeline, frames).visuals[0]).not.toHaveProperty('family');
  });

  it('drops a visual whose words were all cut, with a warning', () => {
    // Word 8 ("Um,") is inside the 2900–3450 cut.
    const setup = setUpVisuals(withVisuals([visual('gone', 8)]), timeline, frames);
    expect(setup.visuals).toEqual([]);
    expect(setup.issues.map((issue) => issue.code)).toEqual(['VISUAL_WORDS_CUT']);
  });
});

describe('holdSplitsForHook (the hook wins the opening)', () => {
  // Word 1 is 800–1050 ms, word 3 starts later, word 5 is 1850–2200 ms.
  const setup = setUpVisuals(
    withVisuals([
      visual('split', 1, { layout: 'split' }),
      visual('plate', 3),
      visual('late-split', 5, { layout: 'split' }),
    ]),
    timeline,
    frames,
  );
  const rows = (visuals: typeof setup.visuals) =>
    visuals.map((item) => [item.visual.id, item.window.startMs, item.exitByMs]);

  it('changes nothing without a hook, or with no split in the hook time', () => {
    expect(holdSplitsForHook(setup, undefined)).toBe(setup);
    expect(holdSplitsForHook(setup, 800)).toBe(setup);
  });

  it('starts a split in the hook time when the hook ends, leaving other visuals', () => {
    const plate = setup.visuals.find((item) => item.visual.id === 'plate');
    const held = holdSplitsForHook(setup, 900);
    expect(rows(held.visuals)).toEqual([
      ['split', 900, plate?.window.startMs],
      ['plate', plate?.window.startMs, 1850],
      ['late-split', 1850, undefined],
    ]);
    expect(held.issues).toBe(setup.issues);
  });

  it('holds a face-circle in the hook time like a split: it starts when the hook ends', () => {
    const circle = setUpVisuals(
      withVisuals([visual('circle', 1, { layout: 'face-circle' }), visual('plate', 3)]),
      timeline,
      frames,
    );
    const held = holdSplitsForHook(circle, 900);
    expect(held.visuals[0]?.visual.id).toBe('circle');
    expect(held.visuals[0]?.window.startMs).toBe(900);
  });

  it('leaves out a split whose words end before the hook, and works out exits again', () => {
    const held = holdSplitsForHook(setup, 1900);
    expect(rows(held.visuals)).toEqual([
      ['plate', setup.visuals[1]?.window.startMs, 1900],
      ['late-split', 1900, undefined],
    ]);
  });
});

describe('MOTION_FAMILIES', () => {
  it("matches the mural style's motion.family enum", () => {
    const url = new URL('../../../../styles/mural/slots.schema.json', import.meta.url);
    const schema = JSON.parse(readFileSync(url, 'utf8')) as {
      properties: { motion: { properties: { family: { enum: string[] } } } };
    };
    expect(schema.properties.motion.properties.family.enum).toEqual([...MOTION_FAMILIES]);
  });
});
