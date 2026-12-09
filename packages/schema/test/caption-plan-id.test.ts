import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEditPlan } from '../src/domain/parse-edit-plan.js';
import { planInput } from './fixtures.js';

/** Same recipe as the MCP planId (sorted keys, sha256, "pl-" + 16 hex); schema cannot import mcp. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => [key, sortKeys(record[key])]),
  );
}

function planIdOf(value: unknown): string {
  const hash = createHash('sha256')
    .update(JSON.stringify(sortKeys(value)))
    .digest('hex');
  return `pl-${hash.slice(0, 16)}`;
}

describe('planId of a plan without captions.preset and captions.tweaks', () => {
  it('is the id recorded before those fields existed (no default was added)', () => {
    const result = parseEditPlan(planInput);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(planIdOf(result.value)).toBe('pl-679f6fe54bbe9721');
    }
  });
});

describe('planId of a plan with pop tweaks but no pop spacing', () => {
  it('is the id recorded before pop spacing existed', () => {
    const captions = { ...planInput.captions, preset: 'word-pop', tweaks: { pop: { scale: 1.2 } } };
    const result = parseEditPlan({ ...planInput, captions });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(planIdOf(result.value)).toBe('pl-551ce989193ce215');
    }
  });
});

describe('planId of a plan with a translation', () => {
  it('differs from the same plan without one, and the old plan id is untouched', () => {
    const withTranslation = parseEditPlan({
      ...planInput,
      captions: {
        translation: { lang: 'hi', segments: [{ startWord: 0, endWord: 1, text: 'namaste' }] },
      },
    });
    const without = parseEditPlan(planInput);

    expect(withTranslation.ok && without.ok).toBe(true);
    if (withTranslation.ok && without.ok) {
      expect(planIdOf(withTranslation.value)).not.toBe(planIdOf(without.value));
      expect(planIdOf(without.value)).toBe('pl-679f6fe54bbe9721');
    }
  });
});
