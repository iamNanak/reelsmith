import { parseEditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  checkScriptLength,
  scriptWordCount,
  starterStoryPlan,
  STORY_PALETTES,
  storyFileName,
  storyIdFromHash,
  storyPalette,
} from './story.js';

describe('storyPalette', () => {
  it('is midnight without a style, and the same palette for the same style every time', () => {
    expect(storyPalette(undefined)).toEqual({
      name: 'midnight',
      colors: STORY_PALETTES['midnight'],
    });
    expect(storyPalette('billboard')).toEqual(storyPalette('billboard'));
    const names = ['billboard', 'layercut', 'aurora', 'minimal', 'neon'].map(
      (id) => storyPalette(id).name,
    );
    expect(new Set(names).size).toBeGreaterThan(1);
  });

  it('has only dark-first #rrggbb palettes of three colours', () => {
    for (const colors of Object.values(STORY_PALETTES)) {
      expect(colors).toHaveLength(3);
      expect(colors.every((colour) => /^#[0-9a-f]{6}$/.test(colour))).toBe(true);
    }
  });
});

describe('storyFileName', () => {
  it('names the file after the title, or the first words of the script', () => {
    expect(storyFileName('Why sleep matters', 'x')).toBe('Why sleep matters.mp4');
    expect(storyFileName(undefined, 'Sleep is a superpower. Seven hours a night.')).toBe(
      'Sleep is a superpower Seven hours.mp4',
    );
    expect(storyFileName('  ', 'नींद क्यों ज़रूरी है')).toBe('नींद क्यों ज़रूरी है.mp4');
  });

  it('keeps only safe characters and falls back to "story"', () => {
    expect(storyFileName('a/b\\c:d*e?"f"<g>|h', '')).toBe('a b c d e f g h.mp4');
    expect(storyFileName('🚀🚀', '')).toBe('story.mp4');
    expect(storyFileName('x'.repeat(100), '')).toBe(`${'x'.repeat(60)}.mp4`);
  });
});

describe('checkScriptLength', () => {
  it('accepts 1–2000 words', () => {
    expect(scriptWordCount('  one\ttwo\nthree ')).toBe(3);
    expect(checkScriptLength('one')).toEqual({ ok: true, value: 1 });
    expect(checkScriptLength(Array(2000).fill('w').join(' ')).ok).toBe(true);
  });

  it('refuses an empty or too long script', () => {
    const empty = checkScriptLength('   ');
    const long = checkScriptLength(Array(2001).fill('w').join(' '));
    expect(empty.ok ? '' : empty.error.code).toBe('SCRIPT_EMPTY');
    expect(long.ok ? '' : long.error.code).toBe('SCRIPT_TOO_LONG');
  });
});

describe('starterStoryPlan', () => {
  it('is a valid plan on the backdrop with captions on and nothing cut', () => {
    const plan = starterStoryPlan({
      backdropPath: '/home/me/.work/story-1/Sleep.mp4',
      analysisId: storyIdFromHash('0123456789abcdef0123'),
      styleId: 'billboard',
    });
    const parsed = parseEditPlan(plan);
    expect(parsed.ok).toBe(true);
    expect(plan).toMatchObject({
      source: { analysisId: 'story-0123456789abcdef' },
      cuts: [],
      captions: { enabled: true },
    });
  });
});
