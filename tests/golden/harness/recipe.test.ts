import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnalysisSchema, EditPlanSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { RecipeSchema, resolveRecipe, TRIM_CUT_ID, type Recipe } from './recipe.js';
import { findPhrase } from './recipe-words.js';

const examples = join(import.meta.dirname, '../../../docs/examples');
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(examples, name), 'utf8'));
const analysis = AnalysisSchema.parse(readJson('billboard-analysis.json'));
const examplePlan = EditPlanSchema.parse(readJson('billboard-plan.json'));
const { words } = analysis.transcript;

const billboard = {
  clip: 'billboard-example',
  style: 'billboard',
  canvases: ['9:16'],
  cuts: 'suggested',
  emphasis: [{ text: 'first' }, { text: 'KNOW' }],
  featured: [
    { text: 'nobody', id: 'f-nobody' },
    { text: 'store', id: 'f-store' },
    { text: 'Orders!', id: 'f-orders' },
  ],
  music: examplePlan.audio.music,
};

function recipe(overrides: Record<string, unknown> = {}): Recipe {
  return RecipeSchema.parse({ ...billboard, ...overrides });
}

function errorsOf(result: ReturnType<typeof resolveRecipe>): string[] {
  return result.ok ? [] : result.error;
}

describe('findPhrase', () => {
  it('matches case- and punctuation-insensitively', () => {
    expect(findPhrase(words, { text: 'STORE', nth: 1 })).toEqual({
      ok: true,
      value: { startWord: 7, endWord: 7 },
    });
  });

  it('picks the nth occurrence', () => {
    // "you" is word 2 and "you." is word 19.
    expect(findPhrase(words, { text: 'you', nth: 2 })).toEqual({
      ok: true,
      value: { startWord: 19, endWord: 19 },
    });
  });

  it('matches a run of words', () => {
    const found = findPhrase(words, { text: 'first  hundred orders', nth: 1 });

    expect(found.ok && found.value).toEqual({ startWord: 10, endWord: 12 });
  });

  it('fails with a message that says to update the recipe', () => {
    expect(findPhrase(words, { text: 'banana', nth: 1 })).toEqual({
      ok: false,
      error: 'recipe word "banana" (nth 1) not in transcript, update the recipe',
    });
    expect(findPhrase(words, { text: 'you', nth: 3 }).ok).toBe(false);
    expect(findPhrase(words, { text: '...', nth: 1 }).ok).toBe(false);
  });
});

describe('resolveRecipe', () => {
  it('rebuilds the example Billboard plan (minus its hand-written caption override)', () => {
    const resolved = resolveRecipe(recipe(), analysis);

    expect(resolved).toEqual({
      ok: true,
      value: { ...examplePlan, captions: { ...examplePlan.captions, overrides: [] } },
    });
  });

  it('defaults nth to 1 and leaves cuts empty for cuts "none"', () => {
    const resolved = resolveRecipe(recipe({ cuts: 'none', featured: [] }), analysis);

    expect(resolved.ok && resolved.value.cuts).toEqual([]);
    expect(resolved.ok && resolved.value.style.slots).toEqual({});
  });

  it('puts captionPreset into captions.preset, and leaves it out when not given', () => {
    const withPreset = resolveRecipe(recipe({ captionPreset: 'one-line' }), analysis);
    expect(withPreset.ok && withPreset.value.captions.preset).toBe('one-line');
    const without = resolveRecipe(recipe(), analysis);
    expect(without.ok && 'preset' in without.value.captions).toBe(false);
    expect(RecipeSchema.safeParse({ ...billboard, captionPreset: 'Big Pop' }).success).toBe(false);
  });

  it('emphasises every word of a phrase once, in order', () => {
    const resolved = resolveRecipe(
      recipe({ emphasis: [{ text: 'hundred orders' }, { text: 'first hundred' }] }),
      analysis,
    );

    expect(resolved.ok && resolved.value.captions.emphasis).toEqual([10, 11, 12]);
  });

  it('turns trimToMs into a manual cut to the end', () => {
    const resolved = resolveRecipe(
      recipe({ cuts: 'none', trimToMs: 8850, featured: [] }),
      analysis,
    );

    expect(resolved.ok && resolved.value.cuts).toEqual([
      { id: TRIM_CUT_ID, range: { startMs: 8850, endMs: 9000 }, reason: 'manual' },
    ]);
  });

  it('starts the trim earlier when a suggested cut crosses the trim point', () => {
    // cut-pause (5150–6650) crosses 6000, so the trim starts at 5150 and replaces it.
    const resolved = resolveRecipe(
      recipe({ trimToMs: 6000, emphasis: [{ text: 'first' }], featured: [] }),
      analysis,
    );

    expect(resolved.ok && resolved.value.cuts.map((cut) => [cut.id, cut.range])).toEqual([
      ['cut-um', { startMs: 2900, endMs: 3450 }],
      [TRIM_CUT_ID, { startMs: 5150, endMs: 9000 }],
    ]);
  });

  it('fails when the trim splits a word', () => {
    // "hundred" is 4200–4500.
    const errors = errorsOf(resolveRecipe(recipe({ trimToMs: 4300, featured: [] }), analysis));

    expect(errors.some((error) => error.startsWith('CUT_SPLITS_WORD at cuts[1].range'))).toBe(true);
  });

  it('fails when a featured word is cut away', () => {
    const errors = errorsOf(
      resolveRecipe(recipe({ featured: [{ text: 'um', id: 'f-um' }] }), analysis),
    );

    expect(errors).toEqual(['featured word "um" (nth 1) is removed by the cuts']);
  });

  it('lists every missing word at once', () => {
    const errors = errorsOf(
      resolveRecipe(
        recipe({ emphasis: [{ text: 'banana' }], featured: [{ text: 'kiwi', nth: 2, id: 'f-k' }] }),
        analysis,
      ),
    );

    expect(errors).toEqual([
      'recipe word "banana" (nth 1) not in transcript, update the recipe',
      'recipe word "kiwi" (nth 2) not in transcript, update the recipe',
    ]);
  });

  it('reports plan errors in a readable form', () => {
    const errors = errorsOf(resolveRecipe(recipe({ canvases: ['9:16', '9:16'] }), analysis));

    expect(errors).toEqual([
      'DUPLICATE_CANVAS at canvases[1]: Canvas "9:16" is listed more than once',
    ]);
  });
});

describe('resolveRecipe translation', () => {
  const translation = {
    lang: 'en',
    segments: [
      { from: { text: 'Nobody' }, to: { text: 'store' }, text: 'Nobody tells you this.' },
      { from: { text: 'first hundred' }, to: { text: 'orders' }, text: 'Your first orders.' },
    ],
  };

  it('turns each segment into the word range from its first to its last phrase', () => {
    const resolved = resolveRecipe(recipe({ translation }), analysis);

    expect(resolved.ok && resolved.value.captions.translation).toEqual({
      lang: 'en',
      segments: [
        { startWord: 0, endWord: 7, text: 'Nobody tells you this.' },
        { startWord: 10, endWord: 12, text: 'Your first orders.' },
      ],
    });
  });

  it('leaves captions.translation out when the recipe has none', () => {
    const resolved = resolveRecipe(recipe(), analysis);

    expect(resolved.ok && 'translation' in resolved.value.captions).toBe(false);
  });

  it('names a segment phrase that is not in the transcript', () => {
    const bad = {
      ...translation,
      segments: [{ ...translation.segments[0], to: { text: 'kiwi' } }],
    };

    const errors = errorsOf(resolveRecipe(recipe({ translation: bad }), analysis));

    expect(errors).toEqual(['recipe word "kiwi" (nth 1) not in transcript, update the recipe']);
  });

  it('fails a segment that ends before it starts', () => {
    const bad = {
      ...translation,
      segments: [{ from: { text: 'store' }, to: { text: 'Nobody' }, text: 'Backwards.' }],
    };

    const errors = errorsOf(resolveRecipe(recipe({ translation: bad }), analysis));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('endWord');
  });
});

describe('RecipeSchema', () => {
  it('rejects unknown keys and bad cut modes', () => {
    expect(RecipeSchema.safeParse({ ...billboard, extra: 1 }).success).toBe(false);
    expect(RecipeSchema.safeParse({ ...billboard, cuts: 'all' }).success).toBe(false);
  });

  it('takes an optional analyze language, e.g. "hi" for a Hindi clip', () => {
    expect(recipe({ language: 'hi' }).language).toBe('hi');
    expect(recipe().language).toBeUndefined();
    expect(RecipeSchema.safeParse({ ...billboard, language: 'h' }).success).toBe(false);
  });
});
