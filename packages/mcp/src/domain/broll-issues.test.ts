import { parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { examplePlanJson } from '../../test/fixtures.js';
import { brollSoundIssues } from './broll-issues.js';

const SOUNDS = ['whoosh', 'click', 'pop', 'ding'];

function planWith(sounds: (string | undefined)[]): EditPlan {
  const broll = sounds.map((sound, i) => ({
    id: `pic-${String(i)}`,
    path: `/p/${String(i)}.jpg`,
    anchor: { startWord: i * 4, endWord: i * 4 + 3 },
    layout: 'card',
    ...(sound === undefined ? {} : { sound }),
  }));
  const parsed = parseEditPlan({ ...examplePlanJson(), broll });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

describe('brollSoundIssues', () => {
  it('an unknown sound is an SFX_UNKNOWN warning with a did-you-mean, at broll[i].sound', () => {
    const issues = brollSoundIssues(planWith([undefined, 'wosh']), SOUNDS);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'SFX_UNKNOWN',
        path: 'broll[1].sound',
        hint: 'Did you mean "whoosh"?',
      }),
    ]);
    expect(issues[0]?.message).toContain("the style's sound is used");
  });

  it('known sounds, "none" and no sound are fine; a plan without broll has none', () => {
    expect(brollSoundIssues(planWith(['pop', 'none', undefined]), SOUNDS)).toEqual([]);
    expect(brollSoundIssues(planWith([]), SOUNDS)).toEqual([]);
  });

  it('with nothing close, the hint lists the sounds', () => {
    const [issue] = brollSoundIssues(planWith(['thunderclap']), SOUNDS);
    expect(issue?.hint).toBe('Use one of: whoosh, click, pop, ding, or "none".');
  });
});
