import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseEditPlan } from '../src/domain/parse-edit-plan.js';
import { VizLayoutSchema } from '../src/domain/viz-spec.js';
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

const examplePlan = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, '../../../docs/examples/billboard-plan.json'),
    'utf8',
  ),
) as Record<string, unknown>;

function withLayouts(layouts: readonly string[]): Record<string, unknown> {
  const visuals = layouts.map((layout, i) => ({
    id: `v-${String(i)}`,
    template: 'stat-card',
    anchor: { startWord: i, endWord: i },
    layout,
    data: {},
  }));
  return { ...planInput, visuals };
}

const OLD_LAYOUTS = ['full-screen', 'lower-plate', 'behind-speaker', 'split'];

describe('viz layouts', () => {
  it('accept face-circle and top-card', () => {
    expect(VizLayoutSchema.parse('face-circle')).toBe('face-circle');
    expect(VizLayoutSchema.parse('top-card')).toBe('top-card');
  });

  it('reject a name that is not a layout', () => {
    expect(VizLayoutSchema.safeParse('circle').success).toBe(false);
  });
});

describe('old plans parse unchanged', () => {
  // Pinned ids: adding a default to any schema field changes the parsed plan and breaks these.
  const cases: [string, unknown, string][] = [
    ['the plain fixture plan', planInput, 'pl-679f6fe54bbe9721'],
    ['docs/examples/billboard-plan.json', examplePlan, 'pl-44a969e17e6d0532'],
    ['a plan using every old layout', withLayouts(OLD_LAYOUTS), 'pl-c2b41546bd0d0f55'],
  ];

  it.each(cases)('%s keeps its planId', (_name, input, planId) => {
    const result = parseEditPlan(input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(planIdOf(result.value)).toBe(planId);
    }
  });
});
