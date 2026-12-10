import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnalysisSchema, checkPlanAgainstAnalysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { goldenDir, readManifest } from '../manifest.js';
import { resolveRecipe } from '../harness/recipe.js';
import { shortRecipe } from './determinism.js';
import { loadCases, parseRecipeFile, selectCases, SMOKE_SET } from './recipes.js';

const BROLL_DIR = '/runs/golden/broll-fixtures';

const recipe = (clip: string, style: string) =>
  JSON.stringify({ clip, style, canvases: ['9:16'], cuts: 'suggested' });

describe('parseRecipeFile', () => {
  it('reads <clip>.<style>.recipe.json into a case', () => {
    const parsed = parseRecipeFile(
      'talking-head-01.billboard.recipe.json',
      recipe('talking-head-01', 'billboard'),
    );

    expect(parsed.ok && parsed.value).toMatchObject({
      id: 'talking-head-01.billboard',
      clipId: 'talking-head-01',
      style: 'billboard',
    });
  });

  it('reads an optional variant: <clip>.<style>.<variant>.recipe.json', () => {
    const parsed = parseRecipeFile(
      'hinglish-hindi-01.mural.bilingual.recipe.json',
      recipe('hinglish-hindi-01', 'mural'),
    );

    expect(parsed.ok && parsed.value).toMatchObject({
      id: 'hinglish-hindi-01.mural.bilingual',
      clipId: 'hinglish-hindi-01',
      style: 'mural',
    });
  });

  it('fails when the file name and the recipe disagree', () => {
    const parsed = parseRecipeFile(
      'talking-head-01.billboard.recipe.json',
      recipe('other-01', 'billboard'),
    );

    expect(parsed).toEqual({
      ok: false,
      error:
        'talking-head-01.billboard.recipe.json: recipe says clip "other-01" and style "billboard"',
    });
  });

  it('fails with the schema problem for a broken recipe', () => {
    const parsed = parseRecipeFile('a-01.b.recipe.json', '{"clip":"a-01"}');

    expect(parsed.ok).toBe(false);
  });
});

describe('selectCases', () => {
  const cases = ['talking-head-01', 'fillers-pauses-02', 'noisy-room-01'].flatMap((clip) =>
    ['billboard', 'layercut'].map((style) => ({ id: `${clip}.${style}`, clipId: clip, style })),
  );

  it('keeps the smoke clips for --set smoke', () => {
    const ids = selectCases(cases, { set: 'smoke' }).map((c) => c.id);

    expect(ids).toEqual([
      'talking-head-01.billboard',
      'talking-head-01.layercut',
      'fillers-pauses-02.billboard',
      'fillers-pauses-02.layercut',
    ]);
  });

  it('narrows by clip and style', () => {
    const picked = selectCases(cases, { set: 'all', clip: 'noisy-room-01', style: 'layercut' });

    expect(picked.map((c) => c.id)).toEqual(['noisy-room-01.layercut']);
  });
});

describe('the checked-in recipes', () => {
  const cases = loadCases();
  const clipIds = new Set(readManifest().clips.map((clip) => clip.id));

  it('cover the smoke set and name clips from the manifest', () => {
    // A clip may have one recipe per style; each smoke clip needs at least one.
    expect([...new Set(selectCases(cases, { set: 'smoke' }).map((c) => c.clipId))].sort()).toEqual(
      [...SMOKE_SET].sort(),
    );
    expect(cases.every((c) => clipIds.has(c.clipId))).toBe(true);
  });

  it('has a Hinglish case with an English second line on Mural, next to the plain one', () => {
    const ids = cases.filter((c) => c.style === 'mural').map((c) => c.id);

    expect(ids).toContain('hinglish-hindi-01.mural');
    const bilingual = cases.find((c) => c.id === 'hinglish-hindi-01.mural.bilingual');
    expect(bilingual?.recipe.translation?.lang).toBe('en');
    expect(
      cases.find((c) => c.id === 'hinglish-hindi-01.mural')?.recipe.translation,
    ).toBeUndefined();
  });

  // The pinned analysis of this clip (any style; analysis does not depend on it): the bilingual recipe must cover every
  // kept word, so the plan has no translation gap or cut warnings.
  const pinned = join(
    goldenDir,
    'expected',
    'hinglish-hindi-01.billboard-fixture',
    'analysis.json',
  );
  it.skipIf(!existsSync(pinned))(
    'the bilingual Hinglish translation covers every kept word',
    () => {
      const analysis = AnalysisSchema.parse(JSON.parse(readFileSync(pinned, 'utf8')));
      const bilingual = cases.find((c) => c.id === 'hinglish-hindi-01.mural.bilingual');
      if (bilingual === undefined) throw new Error('bilingual recipe missing');

      const resolved = resolveRecipe(bilingual.recipe, analysis);

      expect(resolved.ok ? [] : resolved.error).toEqual([]);
      const issues = resolved.ok ? checkPlanAgainstAnalysis(resolved.value, analysis) : [];
      const translation = issues.filter((issue) => issue.code.startsWith('CAPTION_TRANSLATION'));
      expect(translation.map((issue) => issue.code)).toEqual([]);
    },
  );

  const approved = cases
    .map((c) => ({ c, file: join(goldenDir, 'expected', c.id, 'analysis.json') }))
    .filter(({ file }) => existsSync(file));

  it.skipIf(approved.length === 0).each(approved)(
    '$c.id and its short determinism recipe resolve on the approved analysis',
    ({ c, file }) => {
      const analysis = AnalysisSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

      const resolved = resolveRecipe(c.recipe, analysis, { brollDir: BROLL_DIR });

      expect(resolved.ok ? [] : resolved.error).toEqual([]);
      const short = resolveRecipe(shortRecipe(c.recipe, analysis), analysis, {
        brollDir: BROLL_DIR,
      });
      expect(short.ok ? [] : short.error).toEqual([]);
    },
  );

  // Analysis does not depend on the style, so the pinned Billboard analysis of the same clip stands in.
  const pinnedTalking = join(
    goldenDir,
    'expected',
    'talking-head-01.billboard-fixture',
    'analysis.json',
  );
  it.skipIf(!existsSync(pinnedTalking))(
    'the Mural B-roll case has six layouts and resolves, whole and short, with no plan errors',
    () => {
      const analysis = AnalysisSchema.parse(JSON.parse(readFileSync(pinnedTalking, 'utf8')));
      const broll = cases.find((c) => c.id === 'talking-head-01.mural.broll');
      if (broll === undefined) throw new Error('broll recipe missing');

      const resolved = resolveRecipe(broll.recipe, analysis, { brollDir: BROLL_DIR });
      const short = resolveRecipe(shortRecipe(broll.recipe, analysis), analysis, {
        brollDir: BROLL_DIR,
      });

      expect(resolved.ok ? [] : resolved.error).toEqual([]);
      expect(short.ok ? [] : short.error).toEqual([]);
      const layouts = resolved.ok ? (resolved.value.broll ?? []).map((item) => item.layout) : [];
      expect([...new Set(layouts)].sort()).toEqual(
        ['card', 'cutout', 'fit', 'full', 'overlay', 'split-top'].sort(),
      );
      expect(short.ok ? (short.value.broll ?? []).length : 0).toBeGreaterThan(0);
    },
  );
});
