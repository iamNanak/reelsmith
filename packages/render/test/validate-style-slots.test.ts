import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from './fixtures/billboard-example.js';
import { lottieFixture } from './fixtures/lottie-fixture.js';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import type { StyleSource } from '../src/ports/style-source.port.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';

const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));
const { plan, analysis } = billboardExample();
const fixturePlan: EditPlan = { ...plan, style: { ...plan.style, id: 'billboard-fixture' } };

const validate = createValidateStyleSlots({
  styles: createFsStyleSource({ stylesDir: STYLES_DIR }),
  validator: createAjvSlotValidator(),
});

function withSlots(slots: Record<string, unknown>): EditPlan {
  return { ...fixturePlan, style: { id: 'billboard-fixture', slots } };
}

async function codes(target: EditPlan): Promise<string[]> {
  return (await validate(target, analysis)).map((issue) => issue.code);
}

describe('validateStyleSlots with the static fixture style', () => {
  it('accepts the docs/examples billboard plan', async () => {
    expect(await validate(fixturePlan, analysis)).toEqual([]);
  });

  it('reports an unknown style with a did-you-mean hint', async () => {
    const issues = await validate(
      { ...plan, style: { ...plan.style, id: 'billboard-fixtur' } },
      analysis,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'STYLE_UNKNOWN',
        path: 'style.id',
        hint: 'Did you mean `billboard-fixture`?',
      }),
    ]);
  });

  it('reports slot schema problems with plan paths', async () => {
    const issues = await validate(
      withSlots({ featured: [{ id: 'f-a', anchor: { startWord: 0 } }] }),
      analysis,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'MISSING_KEY',
        path: 'style.slots.featured[0].anchor.endWord',
      }),
    ]);
  });

  it('reports anchor problems once the shape is right', async () => {
    const slots = {
      featured: [
        { id: 'f-um', anchor: { startWord: 8, endWord: 8 } },
        { id: 'f-long', anchor: { startWord: 13, endWord: 19 } },
      ],
    };
    expect(await codes(withSlots(slots))).toEqual(['FEATURED_WORD_CUT', 'FEATURED_TEXT_TOO_LONG']);
  });

  it('reports a featured anchor past the transcript and a repeated id', async () => {
    const outside = { featured: [{ id: 'f-x', anchor: { startWord: 50, endWord: 50 } }] };
    expect(await codes(withSlots(outside))).toEqual(['SLOT_ANCHOR_UNKNOWN_WORD']);
    const twice = {
      featured: [
        { id: 'f-nobody', anchor: { startWord: 0, endWord: 0 } },
        { id: 'f-nobody', anchor: { startWord: 7, endWord: 7 } },
      ],
    };
    expect(await codes(withSlots(twice))).toEqual(['SLOT_ID_DUPLICATE']);
  });
});

describe('validateStyleSlots with a hook card (presets-fixture)', () => {
  const featured = (plan.style.slots as { featured: unknown }).featured;
  const withHook = (hook?: unknown): EditPlan => ({
    ...plan,
    style: { id: 'presets-fixture', slots: hook === undefined ? { featured } : { featured, hook } },
  });

  it('accepts a plan with or without a hook', async () => {
    expect(await validate(withHook(), analysis)).toEqual([]);
    const hook = { text: '3 mistakes I made', palette: 'captions', untilWord: 7 };
    // Featured words 0 and 7 are spoken under the hook, so they give way to it (a warning).
    expect(await codes(withHook(hook))).toEqual(['HOOK_OVERLAPS_CUE']);
  });

  it('reports the hook binder errors at the hook path', async () => {
    const issues = await validate(withHook({ text: 'Run 🏃', untilWord: 8 }), analysis);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['HOOK_TEXT_UNSUPPORTED', 'style.slots.hook.text'],
      ['HOOK_END_WORD_CUT', 'style.slots.hook.untilWord'],
    ]);
  });
});

describe('validateStyleSlots with broken styles', () => {
  function memoryStyles(template: unknown): StyleSource {
    return {
      listStyleIds: () => Promise.resolve(['billboard-fixture']),
      readStyle: async (id) => {
        const real = await createFsStyleSource({ stylesDir: STYLES_DIR }).readStyle(id);
        if (!real.ok) return real;
        return ok({ ...real.value, template });
      },
    };
  }

  function validateWith(template: unknown) {
    const run = createValidateStyleSlots({
      styles: memoryStyles(template),
      validator: createAjvSlotValidator(),
    });
    return run(fixturePlan, analysis);
  }

  it('reports a template with embedded glyphs', async () => {
    const issues = await validateWith({ ...lottieFixture(), chars: [{ ch: 'A' }] });
    expect(issues.map((issue) => issue.code)).toEqual(['TEMPLATE_GLYPHS_EMBEDDED']);
  });

  it('reports a template without the binder text layer', async () => {
    const template = { ...lottieFixture(), assets: [] };
    const issues = await validateWith(template);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['TEMPLATE_SLOT_MISSING', 'style.id'],
    ]);
  });

  it('reports a missing style file as TEMPLATE_INVALID', async () => {
    const styles = createFsStyleSource({ stylesDir: STYLES_DIR });
    const result = await styles.readStyle('no-such-style');
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
    expect(await styles.listStyleIds()).toEqual(['billboard-fixture', 'presets-fixture']);
  });

  it('never lists a _drafts folder of half-made styles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'styles-'));
    await mkdir(join(root, '_drafts', 'golden'), { recursive: true });
    await mkdir(join(root, 'mural'));
    expect(await createFsStyleSource({ stylesDir: root }).listStyleIds()).toEqual(['mural']);
  });
});
