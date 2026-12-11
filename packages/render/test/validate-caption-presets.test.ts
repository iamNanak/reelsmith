import { fileURLToPath } from 'node:url';
import { ok, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from './fixtures/billboard-example.js';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../src/domain/caption-paint.js';
import type { CaptionPresetSet } from '../src/domain/caption-presets.js';
import type { StyleFiles, StyleSource } from '../src/ports/style-source.port.js';

const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));
const { plan, analysis } = billboardExample();
const real = createFsStyleSource({ stylesDir: STYLES_DIR });

const keyword: CaptionDesign = {
  ...DEFAULT_CAPTION_DESIGN,
  highlight: { kind: 'keyword', style: 'colour' },
};
const gradient: CaptionDesign = {
  ...DEFAULT_CAPTION_DESIGN,
  emphasisGradient: { from: '#FF4FB3', to: '#FFB13B' },
};
const presets: CaptionPresetSet = {
  defaultId: 'word-pop',
  presets: new Map([
    ['word-pop', { label: 'Word pop', design: DEFAULT_CAPTION_DESIGN }],
    ['keywords', { label: 'Keywords', design: keyword }],
    ['gradient', { label: 'Gradient', design: gradient }],
  ]),
};

/** The billboard fixture under several ids: with presets, as is, and on a 720×1280 canvas. */
const VARIANTS: Record<string, (files: StyleFiles) => StyleFiles> = {
  'with-presets': (files) => ({ ...files, captions: presets }),
  'billboard-fixture': (files) => files,
  'small-canvas': (files) => ({
    ...files,
    template: { ...(files.template as object), w: 720, h: 1280 },
  }),
};

const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(Object.keys(VARIANTS)),
  readStyle: async (id) => {
    const files = await real.readStyle('billboard-fixture');
    const variant = VARIANTS[id];
    if (!files.ok || variant === undefined) return files;
    return ok(variant({ ...files.value, id }));
  },
};

const validate = createValidateStyleSlots({ styles, validator: createAjvSlotValidator() });

function planFor(styleId: string, captions: Partial<EditPlan['captions']>): EditPlan {
  return {
    ...plan,
    style: { ...plan.style, id: styleId },
    captions: { ...plan.captions, ...captions },
  };
}

async function captionIssues(target: EditPlan) {
  const issues = await validate(target, analysis);
  return issues.filter((issue) => issue.path.startsWith('captions.'));
}

describe('validateStyleSlots: caption presets and tweaks', () => {
  it('unknown preset after swap reports did-you-mean', async () => {
    const issues = await captionIssues(planFor('with-presets', { preset: 'word-pops' }));
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'CAPTION_PRESET_UNKNOWN',
        path: 'captions.preset',
        message: 'There is no caption preset "word-pops" in style "with-presets".',
      }),
    ]);
    expect(issues[0]?.hint).toContain('`word-pop`');
  });

  it('preset on a style with only the implicit default', async () => {
    const issues = await captionIssues(planFor('billboard-fixture', { preset: 'two-lines' }));
    expect(issues.map((issue) => [issue.code, issue.hint])).toEqual([
      ['CAPTION_PRESET_UNKNOWN', 'Presets: default.'],
    ]);
  });

  it('caption issues are reported even when slots are wrong', async () => {
    const target = planFor('with-presets', { preset: 'nope-nope-nope' });
    const slots = { featured: [{ id: 'f-a', anchor: { startWord: 0 } }] };
    const issues = await validate({ ...target, style: { ...target.style, slots } }, analysis);
    expect(issues.map((issue) => issue.code).sort()).toEqual([
      'CAPTION_PRESET_UNKNOWN',
      'MISSING_KEY',
    ]);
  });

  it('keyword preset without emphasis warns', async () => {
    const issues = await captionIssues(
      planFor('with-presets', { preset: 'keywords', emphasis: [] }),
    );
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_KEYWORD_NO_EMPHASIS',
        path: 'captions.emphasis',
      }),
    ]);
    const marked = planFor('with-presets', { preset: 'keywords', emphasis: [3] });
    expect(await captionIssues(marked)).toEqual([]);
  });

  it('an emphasis-gradient preset without emphasis warns the same way', async () => {
    const issues = await captionIssues(
      planFor('with-presets', { preset: 'gradient', emphasis: [] }),
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'CAPTION_KEYWORD_NO_EMPHASIS',
        message: expect.stringContaining('gradient') as unknown,
      }),
    ]);
  });

  it('disabled captions skip preset checks', async () => {
    const off = { enabled: false, preset: 'nope', tweaks: { sizePx: 2 } };
    expect(await captionIssues(planFor('with-presets', off))).toEqual([]);
  });

  it('tweaks are re-checked after a style swap', async () => {
    // 60 px is above the 4% floor of a 1280-high design canvas (52) but below 1920's (77).
    const tweaks = { sizePx: 60 };
    expect(await captionIssues(planFor('small-canvas', { tweaks }))).toEqual([]);
    const swapped = await captionIssues(planFor('billboard-fixture', { tweaks }));
    expect(swapped.map((issue) => [issue.code, issue.path])).toEqual([
      ['CAPTION_TWEAK_INVALID', 'captions.tweaks.sizePx'],
    ]);
  });

  it('accepts the plan with a known preset and no tweaks', async () => {
    expect(await validate(planFor('with-presets', { preset: 'word-pop' }), analysis)).toEqual([]);
  });
});
