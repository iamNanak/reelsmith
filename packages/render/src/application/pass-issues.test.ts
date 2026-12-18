import { describe, expect, it } from 'vitest';
import type { FramePasses } from './frame-passes.js';
import { passIssues } from './pass-issues.js';

function passesMissing(missingImages: string[]): FramePasses {
  const quiet = {
    maskMisses: 0,
    missingImages,
    visualsInFront: [],
    visualFallbacks: [],
    emptySplitFrames: 0,
    emojiNoRoom: [],
  };
  return quiet as unknown as FramePasses;
}

describe('passIssues: missing visual images', () => {
  it('names file paths as before, with no hint', () => {
    const [issue] = passIssues(passesMissing(['/photos/a.png']));
    expect(issue).toEqual({
      severity: 'warning',
      code: 'VISUAL_IMAGE_MISSING',
      path: '',
      message: 'Visual images not found, so they were skipped: /photos/a.png.',
    });
  });

  it('tells the agent to install the emoji pack when an emoji is missing', () => {
    const [issue] = passIssues(passesMissing(['/photos/a.png', 'emoji:1f525']));
    expect(issue?.message).toBe(
      'Visual images not found, so they were skipped: /photos/a.png, emoji:1f525.',
    );
    expect(issue?.hint).toBe(
      'Install the emoji pack with install_assets { "ids": ["emoji:noto"] }, then render again.',
    );
  });
});
