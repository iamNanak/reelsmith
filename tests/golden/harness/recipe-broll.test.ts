import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AnalysisSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { RecipeSchema, resolveRecipe } from './recipe.js';
import { brollBefore } from './recipe-broll.js';

const examples = join(import.meta.dirname, '../../../docs/examples');
const analysis = AnalysisSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
);
// resolve() makes it absolute on every OS (a drive letter on Windows).
const BROLL_DIR = resolve('/runs/one/broll-fixtures');

const base = { clip: 'billboard-example', style: 'billboard', canvases: ['9:16'] };
const recipe = (overrides: Record<string, unknown> = {}) =>
  RecipeSchema.parse({ ...base, cuts: 'suggested', ...overrides });

const item = {
  id: 'b-1',
  from: { text: 'first' },
  to: { text: 'orders' },
  asset: 'portrait.png',
  layout: 'fit',
};

describe('a recipe broll', () => {
  it('resolves phrases to anchors and asset ids to <brollDir>/<asset>', () => {
    const resolved = resolveRecipe(
      recipe({ broll: [{ ...item, transition: 'slide', sound: 'none' }] }),
      analysis,
      { brollDir: BROLL_DIR },
    );

    expect(resolved.ok ? [] : resolved.error).toEqual([]);
    expect(resolved.ok && resolved.value.broll).toEqual([
      {
        id: 'b-1',
        path: join(BROLL_DIR, 'portrait.png'),
        anchor: { startWord: 10, endWord: 12 },
        layout: 'fit',
        transition: 'slide',
        sound: 'none',
      },
    ]);
  });

  it('passes trimStartMs into the plan item and rejects a negative one', () => {
    const resolved = resolveRecipe(recipe({ broll: [{ ...item, trimStartMs: 2000 }] }), analysis, {
      brollDir: BROLL_DIR,
    });

    expect(resolved.ok && resolved.value.broll?.[0]?.trimStartMs).toBe(2000);
    expect(() => recipe({ broll: [{ ...item, trimStartMs: -1 }] })).toThrow();
  });

  it('keeps focus and position, and leaves absent options out of the plan', () => {
    const resolved = resolveRecipe(
      recipe({
        broll: [
          { ...item, layout: 'full', focus: { x: 0.5, y: 0.4 } },
          {
            ...item,
            id: 'b-2',
            from: { text: 'come' },
            to: { text: 'know' },
            layout: 'overlay',
            position: 'auto',
          },
        ],
      }),
      analysis,
      { brollDir: BROLL_DIR },
    );

    const [first, second] = resolved.ok ? (resolved.value.broll ?? []) : [];
    expect(first?.focus).toEqual({ x: 0.5, y: 0.4 });
    expect(first).not.toHaveProperty('transition');
    expect(second?.position).toBe('auto');
  });

  it('resolves words that span a recipe cut', () => {
    // "first" ... "come" has the pause cut (5150-6650) in the middle.
    const resolved = resolveRecipe(
      recipe({ broll: [{ ...item, to: { text: 'come' } }] }),
      analysis,
      { brollDir: BROLL_DIR },
    );

    expect(resolved.ok ? [] : resolved.error).toEqual([]);
    expect(resolved.ok && resolved.value.broll?.[0]?.anchor).toEqual({
      startWord: 10,
      endWord: 13,
    });
  });

  it('fails with a readable message when a phrase is not in the transcript', () => {
    const resolved = resolveRecipe(
      recipe({ broll: [{ ...item, to: { text: 'banana' } }] }),
      analysis,
      {
        brollDir: BROLL_DIR,
      },
    );

    expect(resolved.ok ? [] : resolved.error.join(' ')).toContain('"banana"');
  });

  it('fails when the recipe has broll but no brollDir is given', () => {
    const resolved = resolveRecipe(recipe({ broll: [item] }), analysis);

    expect(resolved.ok ? [] : resolved.error.join(' ')).toContain('brollDir');
  });

  it('rejects an asset that is not a golden fixture', () => {
    expect(
      RecipeSchema.safeParse({ ...base, cuts: 'none', broll: [{ ...item, asset: 'x.png' }] })
        .success,
    ).toBe(false);
  });

  it('resolveRecipe without broll returns the same plan as before (existing recipes unchanged)', () => {
    const plain = resolveRecipe(recipe(), analysis);
    const withOptions = resolveRecipe(recipe(), analysis, { brollDir: BROLL_DIR });

    expect(plain.ok && plain.value).not.toHaveProperty('broll');
    expect(withOptions).toEqual(plain);
  });
});

describe('brollBefore', () => {
  it('keeps only the items whose words end before the trim point', () => {
    const items = recipe({
      broll: [item, { ...item, id: 'b-2', from: { text: 'come' }, to: { text: 'know' } }],
    }).broll;

    const kept = brollBefore(items, { words: analysis.transcript.words, trimToMs: 6000 });

    expect(kept?.map((entry) => entry.id)).toEqual(['b-1']);
  });

  it('passes undefined through', () => {
    expect(
      brollBefore(undefined, { words: analysis.transcript.words, trimToMs: 6000 }),
    ).toBeUndefined();
  });
});
