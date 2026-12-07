import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnalysisSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { RecipeSchema, resolveRecipe } from '../harness/recipe.js';
import { shortRecipe, trimPoint } from './determinism.js';
import { explainFailure, withTimeout } from './failure.js';
import { stillTimes } from './still-times.js';

const caption = (startMs: number) => ({ word: 0, text: 'w', startMs, endMs: startMs + 100 });

describe('stillTimes', () => {
  it('picks the middle of the first cue and two captions a third and two thirds in', () => {
    const times = stillTimes({
      cueEvents: [{ slot: 'featured', id: 'f-1', startMs: 1000, endMs: 3000 }],
      captionEvents: [0, 1000, 2000, 3000, 4000, 5000].map(caption),
    });

    expect(times).toEqual([
      { name: 'cue', atMs: 2000 },
      { name: 'caption-1', atMs: 2050 },
      { name: 'caption-2', atMs: 4050 },
    ]);
  });

  it('leaves out the cue when there is none', () => {
    expect(stillTimes({ cueEvents: [], captionEvents: [] })).toEqual([]);
  });
});

describe('explainFailure', () => {
  it('turns a missing whisper model into a MODEL_MISSING note', () => {
    expect(explainFailure('analyze failed:\nMODEL_MISSING: no ggml-small.bin')).toMatch(
      /^MODEL_MISSING: .*REELSMITH_MODELS_DIR/,
    );
  });

  it('notes a missing Vision helper', () => {
    expect(explainFailure('The person-mask helper was not found at /x')).toMatch(
      /^masks-unavailable: /,
    );
  });

  it('keeps other messages as they are', () => {
    expect(explainFailure('render failed: boom')).toBe('render failed: boom');
  });
});

describe('withTimeout', () => {
  it('gives the work result when it is fast enough', async () => {
    await expect(withTimeout(Promise.resolve(3), { ms: 50, label: 'x' })).resolves.toBe(3);
  });

  it('rejects with a timeout message when the work hangs', async () => {
    const never = new Promise<number>(() => undefined);

    await expect(withTimeout(never, { ms: 10, label: 'talking-head-01' })).rejects.toThrow(
      'talking-head-01 timed out after 0 s',
    );
  });
});

describe('shortRecipe', () => {
  const examples = join(import.meta.dirname, '../../../docs/examples');
  const analysis = AnalysisSchema.parse(
    JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
  );
  const recipe = RecipeSchema.parse({
    clip: 'billboard-example',
    style: 'billboard',
    canvases: ['9:16'],
    cuts: 'suggested',
    featured: [{ id: 'f-1', text: 'store' }],
  });

  it('trims the reel to a second past the last featured word, between two words', () => {
    const short = shortRecipe(recipe, analysis);
    const store = analysis.transcript.words[7];

    expect(short.trimToMs).toBeGreaterThan((store?.range.endMs ?? 0) + 1000);
    expect(short.trimToMs).toBeLessThan(analysis.media.durationMs);
    expect(resolveRecipe(short, analysis).ok).toBe(true);
  });
});

describe('trimPoint', () => {
  const words = [
    { range: { startMs: 0, endMs: 500 } },
    { range: { startMs: 800, endMs: 1300 } },
    { range: { startMs: 1600, endMs: 2000 } },
  ];

  it('never lands inside a word that is being spoken at the target time', () => {
    expect(trimPoint(words, 1000)).toBe(1450);
  });

  it('uses the middle of the gap the target falls in', () => {
    expect(trimPoint(words, 600)).toBe(700);
  });

  it('gives undefined past the last word', () => {
    expect(trimPoint(words, 2500)).toBeUndefined();
  });
});
