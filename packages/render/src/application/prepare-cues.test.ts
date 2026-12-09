import { readFileSync } from 'node:fs';
import type { EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { parseHookPresets } from '../domain/hook-presets.js';
import { injectSlots } from '../domain/lottie-inject.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import { prepareRender } from './prepare-render.js';

const DIR = new URL('../../test/fixtures/static-style/presets-fixture/', import.meta.url);
const readJson = (name: string): unknown => JSON.parse(readFileSync(new URL(name, DIR), 'utf8'));
const hooks = parseHookPresets(readJson('hooks.json'), {
  styleId: 'presets-fixture',
  designSize: { width: 1080, height: 1920 },
});
if (!hooks.ok) throw new Error(hooks.error.message);
const pills = readJson('hooks/pills.json');
const style: StyleFiles = {
  id: 'presets-fixture',
  template: readJson('template.json'),
  slotSchema: readJson('slots.schema.json'),
  hooks: hooks.value,
  hookTemplates: { pills },
};
const example = billboardExample();

function planWith(slots: Record<string, unknown>): EditPlan {
  const { featured } = example.plan.style.slots as { featured: unknown };
  return { ...example.plan, style: { id: 'presets-fixture', slots: { featured, ...slots } } };
}

function prepare(slots: Record<string, unknown>) {
  const result = prepareRender(planWith(slots), example.analysis, style);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('prepareRender with a hook card (T4)', () => {
  it('keeps featured cues as before, behind the speaker, when the plan has no hook', () => {
    const { cues, issues } = prepare({});
    expect(cues.map((cue) => [cue.key, cue.layer])).toEqual([
      ['featured/f-nobody', 'back'],
      ['featured/f-store', 'back'],
      ['featured/f-orders', 'back'],
    ]);
    expect(cues.every((cue) => cue.template === style.template && cue.hook === undefined)).toBe(
      true,
    );
    expect(issues).toEqual([]);
  });

  it('fills featured cues with text only (no colours), byte for byte as before', () => {
    const [first] = prepare({ hook: { text: 'WAIT' } }).cues;
    const expected = injectSlots(style.template, { texts: { hero: 'Nobody' }, colors: {} });
    expect(JSON.stringify(first?.lottie)).toBe(JSON.stringify(expected.ok && expected.value));
  });

  it('adds one front hook cue that plays its preset file, settled from 0 ms', () => {
    const { cues } = prepare({ hook: { text: 'Three mistakes', palette: 'lime', untilWord: 7 } });
    const hook = cues.find((cue) => cue.key === 'hook/hook');
    expect(hook).toMatchObject({ layer: 'front', template: pills });
    expect(hook?.hook).toMatchObject({ preset: 'pills', palette: 'lime', captions: 'hide' });
    expect(hook?.schedule).toMatchObject({ startMs: 0, visibleFromMs: 0, anchorEndMs: 2750 });
    expect(hook?.schedule.visibleToMs).toBe(2750 + 300); // hook.out is 9 frames at 30 fps
  });

  it("writes the palette into the hook's color: layers and leaves its lines for load time", () => {
    const { cues } = prepare({ hook: { text: 'Three mistakes', palette: 'lime' } });
    const lottie = JSON.stringify(cues.find((cue) => cue.key === 'hook/hook')?.lottie);
    expect(lottie).toContain(JSON.stringify([198 / 255, 1, 0, 1])); // #C6FF00 plate
    expect(lottie).toContain('"t":"LINE 1"');
  });

  it('fails with the binder error for a bad hook', () => {
    const result = prepareRender(
      planWith({ hook: { text: 'x', preset: 'pill' } }),
      example.analysis,
      style,
    );
    expect(result.ok ? undefined : result.error.code).toBe('HOOK_PRESET_UNKNOWN');
  });

  it('fails with TEMPLATE_INVALID when the preset has no Lottie', () => {
    const plan = planWith({ hook: { text: 'WAIT' } });
    const result = prepareRender(plan, example.analysis, { ...style, hookTemplates: {} });
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
  });
});
