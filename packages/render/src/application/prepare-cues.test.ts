import { readFileSync } from 'node:fs';
import { buildTimeline, type EditPlan, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { scheduleCues } from '../domain/cue-schedule.js';
import { parseHookPresets } from '../domain/hook-presets.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { readCueMarkers } from '../domain/lottie-markers.js';
import { bindSlots, readBinderConfigs } from '../domain/slot-binders.js';
import { styleBindInput } from './prepare-cues.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import type { PreparedCue } from './prepare-cues.js';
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
    const [first] = prepare({}).cues;
    const expected = injectSlots(style.template, { texts: { hero: 'Nobody' }, colors: {} });
    expect(JSON.stringify(first?.lottie)).toBe(JSON.stringify(expected.ok && expected.value));
    const store = (cues: readonly PreparedCue[]) =>
      JSON.stringify(cues.find((cue) => cue.key === 'featured/f-orders')?.lottie);
    expect(store(prepare({ hook: { text: 'WAIT' } }).cues)).toBe(store(prepare({}).cues));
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

describe('prepareRender: the hook card wins the opening (T9)', () => {
  it('schedules featured cues exactly as scheduleCues does when there is no hook', () => {
    const plan = planWith({});
    const timeline = buildTimeline(plan, example.analysis);
    const configs = readBinderConfigs(style.slotSchema);
    const markers = readCueMarkers(style.template, 'featured');
    if (!configs.ok || !markers.ok) throw new Error('fixture style is broken');
    const input = styleBindInput({ plan, analysis: example.analysis, style, timeline });
    const bound = bindSlots(input, configs.value).cues;
    const direct = scheduleCues(bound, { markers: markers.value, durationMs: timeline.durationMs });
    const { cues, issues } = prepare({});
    expect(cues.map((cue) => cue.schedule)).toEqual(direct);
    expect(issues).toEqual([]);
  });

  it('starts featured cues after the hook ends, dropping one with no time left', () => {
    const featured = [
      { id: 'f-gone', anchor: { startWord: 0, endWord: 0 } },
      { id: 'f-long', anchor: { startWord: 2, endWord: 13 }, text: 'Long' },
    ];
    const { cues, issues } = prepare({ featured, hook: { text: 'WAIT', untilWord: 7 } });
    const hook = cues.find((cue) => cue.key === 'hook/hook')?.schedule;
    const long = cues.find((cue) => cue.key === 'featured/f-long')?.schedule;
    expect(cues.map((cue) => cue.key)).toEqual(['featured/f-long', 'hook/hook']);
    expect(long?.visibleFromMs).toBe(Math.ceil(hook?.visibleToMs ?? NaN));
    expect(long?.startMs).toBe(long?.visibleFromMs); // the entrance plays in full
    expect(issues.filter((issue) => issue.code.startsWith('HOOK_'))).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'HOOK_OVERLAPS_CUE',
        path: 'style.slots.featured',
        message:
          'The hook card is on until 3050 ms, so cue f-long starts after it; cue f-gone is not shown (its words end first).',
      }),
    ]);
  });

  it('warns about a split screen and a visual in the hook time, not a later one', () => {
    const base = { template: 'counter', data: { value: 1 }, theme: 'style-default' } as const;
    const visual = (id: string, word: number, layout: Visual['layout']): Visual => ({
      ...base,
      id,
      anchor: { startWord: word, endWord: word + 1 },
      layout,
    });
    const visuals = [
      visual('v-split', 1, 'split'),
      visual('v-plate', 2, 'lower-plate'),
      visual('v-late', 14, 'lower-plate'),
    ];
    const plan = { ...planWith({ hook: { text: 'WAIT' } }), visuals };
    const result = prepareRender(plan, example.analysis, style);
    const issues = result.ok ? result.value.issues : [];
    const overlaps = issues.filter((issue) => issue.code.startsWith('HOOK_OVERLAPS_'));
    expect(overlaps.map((issue) => [issue.code, issue.path])).toEqual([
      ['HOOK_OVERLAPS_CUE', 'style.slots.featured'],
      ['HOOK_OVERLAPS_SPLIT', 'visuals[0]'],
      ['HOOK_OVERLAPS_VISUAL', 'visuals[1]'],
    ]);
  });

  it('warns about a face-circle in the hook time as it does a split', () => {
    const visuals: Visual[] = [
      {
        id: 'v-circle',
        template: 'counter',
        data: { value: 1 },
        theme: 'style-default',
        anchor: { startWord: 1, endWord: 2 },
        layout: 'face-circle',
      },
    ];
    const plan = { ...planWith({ hook: { text: 'WAIT' } }), visuals };
    const result = prepareRender(plan, example.analysis, style);
    const issues = result.ok ? result.value.issues : [];
    const [issue] = issues.filter((i) => i.path === 'visuals[0]');
    expect(issue?.code).toBe('HOOK_OVERLAPS_SPLIT');
    expect(issue?.message).toContain('so face-circle "v-circle"');
  });
});
