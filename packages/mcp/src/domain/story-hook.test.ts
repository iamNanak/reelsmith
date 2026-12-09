import { describe, expect, it } from 'vitest';
import { storyHook } from './story-hook.js';

const FAKE_HOOK_PRESET = {
  id: 'pills',
  label: 'Pills',
  palettes: ['white'],
  positions: ['upper'],
  maxChars: 60,
  maxLines: 3,
  defaultMs: 3000,
  isDefault: true,
};
const presets = [{ ...FAKE_HOOK_PRESET, maxChars: 20 }];

describe('storyHook', () => {
  it('uses the title as the hook text, spaces tidied', () => {
    expect(storyHook('  Why sleep   matters ', presets)).toEqual({ text: 'Why sleep matters' });
  });

  it("shortens a long title at the last whole word within the default preset's maxChars", () => {
    expect(storyHook('Three habits fix your sleep tonight', presets)).toEqual({
      text: 'Three habits fix',
    });
    expect(storyHook('Sleep better, live longer, feel great', presets)).toEqual({
      text: 'Sleep better, live',
    });
    expect(storyHook('Sleep: the secret weapon', presets)).toEqual({ text: 'Sleep: the secret' });
  });

  it('keeps a title of exactly maxChars whole', () => {
    expect(storyHook('Twenty chars exactly', presets)).toEqual({ text: 'Twenty chars exactly' });
  });

  it('gives no hook without presets, without a title, with an emoji or one long word', () => {
    expect(storyHook('Why sleep matters', [])).toBeUndefined();
    expect(storyHook(undefined, presets)).toBeUndefined();
    expect(storyHook('   ', presets)).toBeUndefined();
    expect(storyHook('Sleep better 😴', presets)).toBeUndefined();
    expect(storyHook('Go 🇮🇳', presets)).toBeUndefined();
    expect(storyHook('Donaudampfschifffahrtsgesellschaft', presets)).toBeUndefined();
  });

  it('measures the default preset, not the first one', () => {
    const wide = { ...FAKE_HOOK_PRESET, id: 'wide', maxChars: 60, isDefault: false };
    const both = [wide, { ...FAKE_HOOK_PRESET, maxChars: 10 }];
    expect(storyHook('Why sleep matters', both)).toEqual({ text: 'Why sleep' });
  });
});
