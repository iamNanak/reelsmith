import { parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { examplePlanJson } from '../../test/fixtures.js';
import { hookImageIssues } from './hook-image-issues.js';

function planWith(hook: Record<string, unknown> | undefined): EditPlan {
  const json = examplePlanJson();
  const slots = hook === undefined ? {} : { hook };
  const style = { ...(json['style'] as Record<string, unknown>), slots };
  const parsed = parseEditPlan({ ...json, style });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const there = new Set(['/Users/me/pics/logo.png', 'C:\\pics\\logo.webp']);
const exists = (path: string): boolean => there.has(path);
const run = (image?: string) =>
  hookImageIssues(planWith({ text: 'WAIT', ...(image === undefined ? {} : { image }) }), exists);

describe('hookImageIssues', () => {
  it('missing file → HOOK_IMAGE_MISSING', () => {
    const issues = run('/Users/me/pics/gone.png');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      code: 'HOOK_IMAGE_MISSING',
      path: 'style.slots.hook.image',
    });
    expect(issues[0]?.message).toContain('/Users/me/pics/gone.png');
  });

  it('a file that is there, on macOS or Windows → none', () => {
    expect(run('/Users/me/pics/logo.png')).toEqual([]);
    expect(run('C:\\pics\\logo.webp')).toEqual([]);
  });

  it('a file that is not a PNG, JPG or WebP → HOOK_IMAGE_MISSING', () => {
    there.add('/Users/me/pics/logo.gif');
    expect(run('/Users/me/pics/logo.gif').map((issue) => issue.code)).toEqual([
      'HOOK_IMAGE_MISSING',
    ]);
  });

  it('an emoji picture → none: plan_edit checks only files, the render reports a missing emoji', () => {
    expect(run('🔥')).toEqual([]);
    expect(run('1f525')).toEqual([]);
  });

  it('no hook, or a hook without a picture → none', () => {
    expect(hookImageIssues(planWith(undefined), exists)).toEqual([]);
    expect(run()).toEqual([]);
  });
});
