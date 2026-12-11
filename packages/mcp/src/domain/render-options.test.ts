import { describe, expect, it } from 'vitest';
import { exampleAnalysis, examplePlan } from '../../test/fixtures.js';
import { applyRenderOptions, hasRenderOptions, renderJobKey } from './render-options.js';

const analysis = exampleAnalysis();
const plan = examplePlan();

describe('renderJobKey', () => {
  it('is the planId alone without options, so earlier render jobs are still found', () => {
    expect(renderJobKey('plan-1', {})).toBe('plan-1');
    expect(renderJobKey('plan-1', { enhance: 'off' })).toBe('plan-1');
  });

  it('differs per option set and ignores key order', () => {
    const a = renderJobKey('plan-1', { enhance: 'standard' });
    const b = renderJobKey('plan-1', {
      censor: { mode: 'bleep', words: ['x'], defaults: true },
      enhance: 'standard',
    });
    const c = renderJobKey('plan-1', {
      enhance: 'standard',
      censor: { defaults: true, words: ['x'], mode: 'bleep' },
    });
    expect(a).not.toBe('plan-1');
    expect(b).not.toBe(a);
    expect(b).toBe(c);
  });

  it('knows when there is nothing to apply', () => {
    expect(hasRenderOptions({ enhance: 'off' })).toBe(false);
    expect(hasRenderOptions({ enhance: 'light' })).toBe(true);
  });
});

describe('applyRenderOptions', () => {
  it('passes the plan through untouched with no options', () => {
    const applied = applyRenderOptions({ plan, analysis, options: {} });
    expect(applied.plan).toBe(plan);
    expect(applied.voice).toBeUndefined();
    expect(applied.warnings).toEqual([]);
  });

  it('asks encode for the voice clean-up', () => {
    const applied = applyRenderOptions({ plan, analysis, options: { enhance: 'strong' } });
    expect(applied.voice).toEqual({ enhance: 'strong' });
    expect(applied.summary).toEqual({ enhance: 'strong' });
  });

  it('hides kept words in sound and captions, matching what the caption shows', () => {
    const options = {
      censor: { mode: 'mute' as const, words: ['store', 'Um', '100'], defaults: true },
    };
    const applied = applyRenderOptions({ plan, analysis, options });
    const store = analysis.transcript.words[7];
    const hundred = analysis.transcript.words[11];
    // "Um," (8) is cut; word 11 shows its override "100", so that is what matches and masks.
    expect(applied.voice?.censor).toEqual({
      mode: 'mute',
      ranges: [store?.range, hundred?.range],
    });
    expect(applied.plan.captions.overrides).toEqual([
      { word: 7, text: 's****.' },
      { word: 11, text: '1**' },
    ]);
    expect(applied.summary).toEqual({
      censor: {
        mode: 'mute',
        words: [
          { word: 7, text: 's****.' },
          { word: 11, text: '1**' },
        ],
      },
    });
  });

  it('warns when the list matches no kept word, so a typo is not silently ignored', () => {
    const options = { censor: { mode: 'bleep' as const, words: ['zebra'], defaults: false } };
    const applied = applyRenderOptions({ plan, analysis, options });
    expect(applied.plan).toBe(plan);
    expect(applied.voice).toBeUndefined();
    expect(applied.warnings).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CENSOR_NO_MATCH',
        path: 'censor.words',
      }),
    ]);
  });
});
