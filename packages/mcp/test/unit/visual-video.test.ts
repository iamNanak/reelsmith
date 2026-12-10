import { describe, expect, it } from 'vitest';
import { visualImageIssues, visualImages } from '../../src/domain/visual-issues.js';
import { examplePlan } from '../fixtures.js';

describe('video B-roll in plan checks', () => {
  const visual = {
    id: 'broll-1',
    template: 'video',
    anchor: { startWord: 1, endWord: 2 },
    layout: 'split' as const,
    data: { video: '/clips/street.mp4', startMs: 1200 },
    theme: 'style-default',
  };

  it('checks a clip on disk like an image', () => {
    const plan = examplePlan({ visuals: [visual] });
    expect(visualImages(plan)).toEqual([
      { path: 'visuals[0].data.video', file: '/clips/street.mp4' },
    ]);
    expect(visualImageIssues(plan, new Set())).toEqual([]);
    const missing = visualImageIssues(plan, new Set(['/clips/street.mp4']));
    expect(missing[0]).toMatchObject({
      code: 'VISUAL_IMAGE_MISSING',
      path: 'visuals[0].data.video',
      message: 'No file at /clips/street.mp4.',
    });
  });
});
