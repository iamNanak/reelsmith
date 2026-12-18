import { engineError, err, ok, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { exampleAnalysis, examplePlan, examplePlanJson } from '../../test/fixtures.js';
import { planCraftIssues } from './craft-checks.js';

function planWithImage(image: string): EditPlan {
  const style = examplePlanJson()['style'] as Record<string, unknown>;
  return examplePlan({ style: { ...style, slots: { hook: { text: 'WAIT', image } } } });
}

function check(plan: EditPlan, there: readonly string[]) {
  const asked: string[] = [];
  const files = {
    inspect: (path: string) => {
      asked.push(path);
      return Promise.resolve(
        there.includes(path)
          ? ok({ path, sizeBytes: 1 } as never)
          : err(engineError('CLIP_NOT_FOUND', 'no file')),
      );
    },
  };
  const deps = { work: { loadFaceTrack: () => Promise.resolve(undefined) }, files };
  const run = planCraftIssues(
    { deps, plan, stored: { analysis: exampleAnalysis() }, terms: [] },
    { styles: [], tracks: [] },
  );
  return { asked, run };
}

const codes = async (run: Promise<{ code: string }[]>) => (await run).map((issue) => issue.code);

describe('planCraftIssues hook picture', () => {
  it('warns HOOK_IMAGE_MISSING for a hook picture file that is not there', async () => {
    const { asked, run } = check(planWithImage('/Users/me/gone.png'), []);
    expect(await codes(run)).toContain('HOOK_IMAGE_MISSING');
    expect(asked).toEqual(['/Users/me/gone.png']);
  });

  it('checks nothing for a picture that is there, or an emoji', async () => {
    const found = check(planWithImage('/Users/me/logo.png'), ['/Users/me/logo.png']);
    expect(await codes(found.run)).not.toContain('HOOK_IMAGE_MISSING');
    const emoji = check(planWithImage('🔥'), []);
    expect(await codes(emoji.run)).not.toContain('HOOK_IMAGE_MISSING');
    expect(emoji.asked).toEqual([]);
  });
});
