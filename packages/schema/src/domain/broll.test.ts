import { describe, expect, it } from 'vitest';
import { parsedPlan, planInput } from '../../test/fixtures.js';
import {
  BrollItemSchema,
  BROLL_LAYOUTS,
  BROLL_MAX_ITEMS,
  brollSources,
  brollWaitsForHook,
} from './broll.js';
import { EditPlanSchema } from './edit-plan.js';
import { checkPlanShape } from './plan-shape-rules.js';
import { parseEditPlan } from './parse-edit-plan.js';

const item = {
  id: 'b1',
  path: '/p/a.jpg',
  anchor: { startWord: 1, endWord: 3 },
  layout: 'full' as const,
};

function codesAt(input: unknown): [string, string][] {
  const result = parseEditPlan(input);
  if (result.ok) throw new Error('expected a parse failure');
  return result.error.map((issue) => [issue.code, issue.path]);
}

describe('broll plan field', () => {
  it('keeps a plan without broll free of the key (planId unchanged)', () => {
    const plan = EditPlanSchema.parse(planInput);
    expect(Object.keys(plan)).not.toContain('broll');
  });

  it('fills no defaults into a broll item', () => {
    const plan = parsedPlan({ broll: [item] });
    expect(plan.broll?.[0]).toEqual(item);
    expect(Object.keys(plan.broll?.[0] ?? {})).toEqual(Object.keys(item));
  });

  it('accepts every layout, "none" as a transition or sound, and a full item', () => {
    for (const layout of BROLL_LAYOUTS) {
      expect(BrollItemSchema.safeParse({ ...item, layout }).success).toBe(true);
    }
    const full = {
      ...item,
      trimStartMs: 1500,
      focus: { x: 0.5, y: 0.35 },
      position: 'upper',
      transition: 'none',
      sound: 'none',
    };
    expect(BrollItemSchema.parse(full)).toEqual(full);
  });

  it('rejects 41 items', () => {
    const items = Array.from({ length: BROLL_MAX_ITEMS + 1 }, (_, i) => ({
      ...item,
      id: `b${String(i)}`,
    }));
    expect(EditPlanSchema.safeParse({ ...planInput, broll: items }).success).toBe(false);
  });

  it('rejects a relative path, focus 1.2 and an unknown layout', () => {
    expect(BrollItemSchema.safeParse({ ...item, path: 'a.jpg' }).success).toBe(false);
    expect(BrollItemSchema.safeParse({ ...item, focus: { x: 1.2, y: 0.5 } }).success).toBe(false);
    expect(BrollItemSchema.safeParse({ ...item, layout: 'wide' }).success).toBe(false);
    expect(BrollItemSchema.safeParse({ ...item, extra: 1 }).success).toBe(false);
  });

  it('reports a bad broll item through parseEditPlan with its path', () => {
    const found = codesAt({ ...planInput, broll: [{ ...item, layout: 'wide' }] });
    expect(found.map(([, path]) => path)).toContain('broll[0].layout');
  });

  it('reports DUPLICATE_ID across visuals and broll at broll[0].id', () => {
    const plan = parsedPlan({
      visuals: [
        {
          id: 'b1',
          template: 'stat-counter',
          anchor: { startWord: 8, endWord: 9 },
          layout: 'full-screen',
          data: { value: 3, unit: 'x', label: 'growth' },
        },
      ],
      broll: [item],
    });
    const issues = checkPlanShape(plan).filter((issue) => issue.code === 'DUPLICATE_ID');
    expect(issues.map((issue) => issue.path)).toEqual(['broll[0].id']);
    expect(issues[0]?.hint).toContain('B-roll');
  });

  it('reads extra pictures and a hold time, within their ranges', () => {
    const run = { ...item, layout: 'sequence', extraPaths: ['/p/b.jpg'], holdMs: 600 };
    expect(BrollItemSchema.parse(run)).toEqual(run);
    expect(BrollItemSchema.safeParse({ ...run, holdMs: 599 }).success).toBe(false);
    expect(BrollItemSchema.safeParse({ ...run, holdMs: 5001 }).success).toBe(false);
    expect(BrollItemSchema.safeParse({ ...run, extraPaths: [] }).success).toBe(false);
    const twelve = Array.from({ length: 12 }, (_, n) => `/p/${String(n)}.jpg`);
    expect(BrollItemSchema.safeParse({ ...run, extraPaths: twelve }).success).toBe(false);
  });

  it('files each picture under the item id, extras under id#n', () => {
    expect(brollSources({ id: 'g', path: '/a.jpg', extraPaths: ['/b.jpg', '/c.jpg'] })).toEqual([
      { key: 'g', path: '/a.jpg' },
      { key: 'g#1', path: '/b.jpg' },
      { key: 'g#2', path: '/c.jpg' },
    ]);
  });

  it('lets only the opening split run in the hook time', () => {
    expect(brollWaitsForHook('split-top')).toBe(false);
    expect(brollWaitsForHook('split-bottom')).toBe(true);
    expect(brollWaitsForHook('sequence')).toBe(true);
    expect(brollWaitsForHook('card')).toBe(false);
    expect(brollWaitsForHook('collage')).toBe(true);
  });

  it('reads a collage of 2 to 4 pictures', () => {
    const collage = { ...item, layout: 'collage', extraPaths: ['/p/b.jpg'], holdMs: 800 };
    expect(BrollItemSchema.parse(collage)).toEqual(collage);
  });
});
