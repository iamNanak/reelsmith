import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnalysisSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { RecipeSchema, resolveRecipe } from './recipe.js';
import { hookUntilMs } from './recipe-hook.js';

const examples = join(import.meta.dirname, '../../../docs/examples');
const analysis = AnalysisSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
);

const recipe = (hook: unknown) =>
  RecipeSchema.parse({
    clip: 'billboard-example',
    style: 'billboard',
    canvases: ['9:16'],
    cuts: 'none',
    featured: [{ id: 'f-1', text: 'orders' }],
    hook,
  });

describe('a recipe hook', () => {
  it('becomes style.slots.hook, with untilWord on the last word of the phrase', () => {
    const resolved = resolveRecipe(
      recipe({ text: 'Your first 100 orders', preset: 'box', until: { text: 'a store' } }),
      analysis,
    );

    expect(resolved.ok && resolved.value.style.slots).toEqual({
      featured: [{ id: 'f-1', anchor: { startWord: 12, endWord: 12 } }],
      hook: { text: 'Your first 100 orders', preset: 'box', untilWord: 7 },
    });
  });

  it('is passed on without untilWord when it has no until phrase', () => {
    const resolved = resolveRecipe(recipe({ text: 'Hi', captions: 'show' }), analysis);

    expect(resolved.ok && resolved.value.style.slots['hook']).toEqual({
      text: 'Hi',
      captions: 'show',
    });
  });

  it('fails with the recipe-word message when the until phrase is not spoken', () => {
    const resolved = resolveRecipe(recipe({ text: 'Hi', until: { text: 'banana' } }), analysis);

    expect(resolved).toEqual({
      ok: false,
      error: ['recipe word "banana" (nth 1) not in transcript, update the recipe'],
    });
  });

  it('gives the end of the until word in source time', () => {
    const hook = recipe({ text: 'Hi', until: { text: 'store' } }).hook;

    expect(hookUntilMs(hook, analysis.transcript.words)).toBe(2750);
    expect(hookUntilMs(undefined, analysis.transcript.words)).toBeUndefined();
  });
});
