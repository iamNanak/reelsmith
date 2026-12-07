import { describe, expect, it } from 'vitest';
import { lottieFixture } from '../../test/fixtures/lottie-fixture.js';
import { injectSlots } from './lottie-inject.js';
import { planCueFonts } from './lottie-fonts.js';

function filled(hero: string): unknown {
  const result = injectSlots(lottieFixture(), { texts: { hero }, colors: {} });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function heroFonts(lottie: unknown): unknown[] {
  const text = JSON.stringify(lottie);
  return [...text.matchAll(/"f":"([^"]+)"/g)].map((match) => match[1]);
}

describe('planCueFonts', () => {
  it('uses the style font file when the style ships one', () => {
    const plan = planCueFonts(filled('store'), new Set(['Anton-Regular']));
    expect(plan.fonts).toEqual({ 'Anton-Regular': { from: 'style', name: 'Anton-Regular' } });
    expect(heroFonts(plan.lottie)).toEqual(['Anton-Regular', 'Anton-Regular']);
  });

  it('falls back to bundled Noto Sans for a font the style does not ship', () => {
    const plan = planCueFonts(filled('store'), new Set());
    expect(plan.fonts).toEqual({ 'Anton-Regular': { from: 'bundled', role: 'latin' } });
  });

  it('switches Devanagari slot text to the bundled Devanagari font', () => {
    const plan = planCueFonts(filled('दुकान'), new Set(['Anton-Regular']));
    expect(heroFonts(plan.lottie)).toEqual(['reelsmith-devanagari', 'reelsmith-devanagari']);
    expect(plan.fonts['reelsmith-devanagari']).toEqual({ from: 'bundled', role: 'devanagari' });
  });

  it('switches emoji-only slot text to the bundled emoji font', () => {
    const plan = planCueFonts(filled('🔥 🔥'), new Set());
    expect(heroFonts(plan.lottie)).toEqual(['reelsmith-emoji', 'reelsmith-emoji']);
  });

  it('never changes its input', () => {
    const lottie = filled('दुकान');
    const before = JSON.stringify(lottie);
    planCueFonts(lottie, new Set());
    expect(JSON.stringify(lottie)).toBe(before);
  });
});
