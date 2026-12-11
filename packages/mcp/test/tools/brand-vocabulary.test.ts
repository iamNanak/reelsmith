import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

describe('brand_vocabulary', () => {
  it('lists, adds (a term again replaces it) and removes terms, and keeps them', async () => {
    h = await startHarness();
    const empty = await h.call('brand_vocabulary', {});
    expect(empty.text).toContain('brand vocabulary: 0 terms');
    await h.call('brand_vocabulary', { add: [{ term: 'Reelsmith' }, { term: 'Zeta' }] });
    const changed = await h.call('brand_vocabulary', {
      add: [{ term: 'reelsmith', soundsLike: ['real smith'] }],
      remove: ['zeta'],
    });
    expect(changed.structured['terms']).toEqual([
      { term: 'reelsmith', soundsLike: ['real smith'] },
    ]);
    expect(changed.text).toContain('  reelsmith (sounds like: real smith)');
    expect(changed.text).toContain('next: plan_edit applies these');
    const again = await h.call('brand_vocabulary', {});
    expect(again.structured['terms']).toEqual(changed.structured['terms']);
  });

  it('makes plan_edit spell the terms right and say what it added', async () => {
    h = await startHarness();
    await h.call('brand_vocabulary', {
      add: [{ term: 'STORE' }, { term: 'Nobodyz', soundsLike: ['nobody tells'] }],
    });
    const { clipPath, analysisId } = await analyzedAndPlanned(h);
    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(planned.isError).toBe(false);
    expect(planned.text).toContain(
      'brand vocabulary: added captions.replace "Nobody tells" → "Nobodyz", "store" → "STORE"',
    );
    expect(planned.structured['brandRules']).toEqual([
      { from: 'Nobody tells', to: 'Nobodyz' },
      { from: 'store', to: 'STORE' },
    ]);
  });

  it('refuses a term that is too long', async () => {
    h = await startHarness();
    const out = await h.call('brand_vocabulary', { add: [{ term: 'x'.repeat(41) }] });
    expect(out.isError).toBe(true);
  });
});
