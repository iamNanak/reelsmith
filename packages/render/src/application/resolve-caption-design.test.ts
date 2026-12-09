import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../domain/caption-paint.js';
import type { CaptionPresetSet } from '../domain/caption-presets.js';
import { resolveCaptionDesign } from './resolve-caption-design.js';

const base = DEFAULT_CAPTION_DESIGN;
const box: CaptionDesign = { ...base, fontPx: 77 };
const set: CaptionPresetSet = {
  defaultId: 'plain',
  presets: new Map([
    ['plain', { label: 'Plain', design: base }],
    ['karaoke-box', { label: 'Karaoke box', design: box }],
  ]),
};

describe('resolveCaptionDesign', () => {
  it('uses the fallback when the style has no preset set', () => {
    expect(resolveCaptionDesign(undefined, base, {})).toBe(base);
  });

  it("returns the set's default design when no preset is asked for", () => {
    expect(resolveCaptionDesign(set, box, {})).toBe(base);
  });

  it('returns the asked-for preset design', () => {
    expect(resolveCaptionDesign(set, base, { preset: 'karaoke-box' })).toBe(box);
  });

  it("falls back to the set's default for an unknown preset", () => {
    expect(resolveCaptionDesign(set, box, { preset: 'nope' })).toBe(base);
  });
});
