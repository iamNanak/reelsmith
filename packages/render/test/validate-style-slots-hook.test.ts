import { fileURLToPath } from 'node:url';
import { ok, type EditPlan, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from './fixtures/billboard-example.js';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import type { HookTextMeasure } from '../src/application/validate-hook.js';
import { graphemeCount } from '../src/domain/scripts.js';
import type { StyleSource } from '../src/ports/style-source.port.js';

/** Hook card checks in plan_edit (hook card plan section 7; edge cases 3, 4 and 26). */
const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));
const fsStyles = createFsStyleSource({ stylesDir: STYLES_DIR });
const { plan, analysis } = billboardExample();
const featured = (plan.style.slots as { featured: unknown }).featured;

const validate = createValidateStyleSlots({
  styles: fsStyles,
  validator: createAjvSlotValidator(),
});

function on(styleId: string, slots: Record<string, unknown>, visuals?: Visual[]): EditPlan {
  const base = { ...plan, style: { id: styleId, slots: { featured, ...slots } } };
  return visuals === undefined ? base : { ...base, visuals };
}

function rows(issues: readonly { code: string; path: string; hint?: string }[]) {
  return issues.map((issue) => [issue.code, issue.path, issue.hint]);
}

describe('edge case 3: a hook on a style without a hook slot', () => {
  it('is SLOT_INVALID at style.slots.hook, not an unknown key', async () => {
    const issues = await validate(on('billboard-fixture', { hook: { text: 'WAIT' } }), analysis);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'SLOT_INVALID',
        path: 'style.slots.hook',
        message: 'Style "billboard-fixture" has no hook card, so style.slots.hook cannot be used.',
      }),
    ]);
  });

  it('is SLOT_INVALID too when the style schema allows extra keys', async () => {
    const styles: StyleSource = {
      listStyleIds: () => fsStyles.listStyleIds(),
      readStyle: async (id) => {
        const real = await fsStyles.readStyle(id);
        if (!real.ok) return real;
        const slotSchema = { ...(real.value.slotSchema as Record<string, unknown>) };
        delete slotSchema.additionalProperties;
        return ok({ ...real.value, slotSchema });
      },
    };
    const run = createValidateStyleSlots({ styles, validator: createAjvSlotValidator() });
    const issues = await run(on('billboard-fixture', { hook: { text: 'WAIT' } }), analysis);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['SLOT_INVALID', 'style.slots.hook'],
    ]);
  });

  it('keeps the other shape problems', async () => {
    const slots = { hook: { text: 'WAIT' }, extra: 1 };
    const issues = await validate(on('billboard-fixture', slots), analysis);
    expect(issues.map((issue) => issue.code)).toEqual(['SLOT_INVALID', 'UNKNOWN_KEY']);
  });
});

describe('edge case 4: unknown preset, palette or position', () => {
  it.each([
    { field: 'preset', name: 'pill', code: 'HOOK_PRESET_UNKNOWN', guess: 'pills' },
    { field: 'palette', name: 'lim', code: 'HOOK_PALETTE_UNKNOWN', guess: 'lime' },
    { field: 'position', name: 'uper', code: 'HOOK_POSITION_UNKNOWN', guess: 'upper' },
  ])('reports $field "$name" with a did-you-mean', async ({ field, name, code, guess }) => {
    const hook = { text: 'WAIT', [field]: name };
    const issues = await validate(on('presets-fixture', { hook }), analysis);
    expect(rows(issues)).toEqual([
      [code, `style.slots.hook.${field}`, expect.stringContaining(`Did you mean \`${guess}\`?`)],
    ]);
  });
});

describe('edge case 26: the hook wins the opening', () => {
  const visual = (id: string, word: number, layout: Visual['layout']): Visual => ({
    id,
    template: 'counter',
    anchor: { startWord: word, endWord: word + 1 },
    layout,
    data: { value: 1 },
    theme: 'style-default',
  });

  it('warns about featured cues, split screens and visuals in the hook time', async () => {
    const visuals = [
      visual('v-split', 1, 'split'),
      visual('v-plate', 2, 'lower-plate'),
      visual('v-late', 14, 'lower-plate'),
    ];
    const issues = await validate(
      on('presets-fixture', { hook: { text: 'WAIT' } }, visuals),
      analysis,
    );
    expect(issues.map((issue) => [issue.severity, issue.code, issue.path])).toEqual([
      ['warning', 'HOOK_OVERLAPS_CUE', 'style.slots.featured'],
      ['warning', 'HOOK_OVERLAPS_SPLIT', 'visuals[0]'],
      ['warning', 'HOOK_OVERLAPS_VISUAL', 'visuals[1]'],
    ]);
  });

  it('says nothing about visuals when the plan has no hook', async () => {
    const issues = await validate(
      on('presets-fixture', {}, [visual('v-split', 1, 'split')]),
      analysis,
    );
    expect(issues).toEqual([]);
  });
});

describe('HOOK_TEXT_OVERFLOW with an optional measurer', () => {
  /** 2 × size a grapheme: far too wide for any hook line at the floor. */
  const wide: HookTextMeasure = {
    painter: {
      measureCueText: ({ text, sizePx }) => graphemeCount(text) * sizePx * 2,
    },
    fonts: {
      bundled: () => Promise.resolve(ok([{ role: 'latin', bytes: new Uint8Array([3]) }])),
      styleFonts: () => Promise.resolve(new Map([['Anton-Regular', new Uint8Array([1])]])),
    },
  };
  const hook = { text: 'THREE MISTAKES I MADE AS A NEW RUNNER', untilWord: 14 };

  it('is reported as a warning in plan_edit when a measurer is given', async () => {
    const run = createValidateStyleSlots({
      styles: fsStyles,
      validator: createAjvSlotValidator(),
      hookText: wide,
    });
    const issues = await run(on('presets-fixture', { hook }), analysis);
    expect(issues.filter((issue) => issue.code === 'HOOK_TEXT_OVERFLOW')).toEqual([
      expect.objectContaining({ severity: 'warning' }),
    ]);
  });

  it('is left to render without one', async () => {
    const issues = await validate(on('presets-fixture', { hook }), analysis);
    expect(issues.map((issue) => issue.code)).not.toContain('HOOK_TEXT_OVERFLOW');
  });
});
