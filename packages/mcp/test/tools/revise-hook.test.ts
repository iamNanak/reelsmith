import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeStyleCatalog,
  FAKE_HOOK_PRESET,
} from '../../src/adapters/fakes/fake-engine.adapter.js';
import type { StyleCatalog } from '../../src/ports/catalog.port.js';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

/** The fake billboard style plus "mural", whose one hook preset has other names. */
async function twoStyles(): Promise<StyleCatalog> {
  const [billboard] = await createFakeStyleCatalog().listStyles();
  if (billboard === undefined) throw new Error('the fake catalog has a style');
  const box = { ...FAKE_HOOK_PRESET, id: 'box', palettes: ['dark'], positions: ['middle'] };
  const mural = { ...billboard, id: 'mural', title: 'Mural', hookPresets: [box] };
  const plain = { ...billboard, id: 'plain', title: 'Plain', hookPresets: [] };
  return { listStyles: () => Promise.resolve([billboard, mural, plain]) };
}

async function start(): Promise<void> {
  h = await startHarness({
    overrides: {
      styles: await twoStyles(),
      validator: {
        validate: () => Promise.resolve([]),
        validateBroll: () => Promise.resolve([]),
      },
    },
  });
}

async function hookOf(planId: unknown): Promise<unknown> {
  const plan = await h.container.services.work.loadPlan(String(planId));
  if (!plan.ok) throw new Error(plan.error.message);
  return plan.value.style.slots['hook'];
}

const hook = { text: '3 mistakes I made', preset: 'pills', palette: 'lime', position: 'upper' };

describe('the hook card in revise', () => {
  it('sets, changes and clears the hook with set_style_slot / clear_style_slot, undoably', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const set = await h.call('revise', {
      planId,
      commands: [{ op: 'set_style_slot', slot: 'hook', value: hook }],
    });
    expect(await hookOf(set.structured['planId'])).toEqual(hook);
    expect(set.text).toContain('hook card: after render, call look with atMs 0, 400');
    const cleared = await h.call('revise', {
      planId: set.structured['planId'],
      commands: [{ op: 'clear_style_slot', slot: 'hook' }],
    });
    expect(await hookOf(cleared.structured['planId'])).toBeUndefined();
    expect(cleared.text).not.toContain('hook card:');
    const undone = await h.call('undo', { planId: cleared.structured['planId'] });
    expect(undone.structured['planId']).toBe(set.structured['planId']);
  });

  it('falls back to the new style hook defaults on swap_style, with a warning; undo restores', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const set = await h.call('revise', {
      planId,
      commands: [{ op: 'set_style_slot', slot: 'hook', value: hook }],
    });
    const withHook = String(set.structured['planId']);
    const swapped = await h.call('revise', {
      planId: withHook,
      commands: [{ op: 'swap_style', id: 'mural' }],
    });
    expect(swapped.isError).toBe(false);
    expect(swapped.text).toContain('WARNING HOOK_PRESET_FALLBACK at style.slots.hook');
    const warnings = swapped.structured['warnings'] as { code: string }[];
    expect(warnings.map((w) => w.code)).toContain('HOOK_PRESET_FALLBACK');
    expect(await hookOf(swapped.structured['planId'])).toEqual({ text: '3 mistakes I made' });
    const undone = await h.call('undo', { planId: swapped.structured['planId'] });
    expect(undone.structured['planId']).toBe(withHook);
    expect(await hookOf(undone.structured['planId'])).toEqual(hook);
  });

  it('tells plan_edit callers how to look at a plan with a hook, and only then', async () => {
    await start();
    const { clipPath, analysisId } = await analyzedAndPlanned(h);
    const style = { id: 'billboard', slots: { hook } };
    const withHook = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, { style }) });
    expect(withHook.text).toContain('hook card: after render, call look with atMs 0, 400');
    const without = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(without.text).not.toContain('hook card:');
  });

  it('keeps the hook as it is when the new style has no hook presets', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const set = await h.call('revise', {
      planId,
      commands: [
        { op: 'set_style_slot', slot: 'hook', value: hook },
        { op: 'swap_style', id: 'plain' },
      ],
    });
    expect(set.text).not.toContain('HOOK_PRESET_FALLBACK');
    expect(await hookOf(set.structured['planId'])).toEqual(hook);
  });
});
