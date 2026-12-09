import { fileURLToPath } from 'node:url';
import { ok, type CaptionTranslation, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from './fixtures/billboard-example.js';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import type { TranslationDesign } from '../src/domain/caption-axes.js';
import { DEFAULT_CAPTION_DESIGN } from '../src/domain/caption-paint.js';
import type { CaptionPresetSet } from '../src/domain/caption-presets.js';
import type { StyleFiles, StyleSource } from '../src/ports/style-source.port.js';

/**
 * The style-dependent translation checks (ruling R7): HIDDEN when captions are off, UNSUPPORTED
 * when the preset has no second-line design, and the TOO_LONG length hint (B22, B24).
 */
const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));
const { plan, analysis } = billboardExample();
const real = createFsStyleSource({ stylesDir: STYLES_DIR });

const SECOND_LINE: TranslationDesign = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
};
const presets: CaptionPresetSet = {
  defaultId: 'plain',
  presets: new Map([
    ['plain', { label: 'Plain', design: DEFAULT_CAPTION_DESIGN }],
    ['duo', { label: 'Duo', design: { ...DEFAULT_CAPTION_DESIGN, translation: SECOND_LINE } }],
  ]),
};

const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(['bilingual', 'billboard-fixture']),
  readStyle: async (id) => {
    const files = await real.readStyle('billboard-fixture');
    if (!files.ok || id !== 'bilingual') return files;
    const bilingual: StyleFiles = { ...files.value, id, captions: presets };
    return ok(bilingual);
  },
};

const validate = createValidateStyleSlots({ styles, validator: createAjvSlotValidator() });

const SPANISH: CaptionTranslation = {
  lang: 'es',
  segments: [
    { startWord: 0, endWord: 3, text: 'Nadie te dice esto' },
    { startWord: 4, endWord: 7, text: 'sobre llevar una tienda.' },
  ],
};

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

describe('validateStyleSlots: translation hidden (B22)', () => {
  it('warns when captions are off, so nothing of the translation is drawn', async () => {
    const issues = await captionIssues(
      planFor('bilingual', { enabled: false, translation: SPANISH }),
    );
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_HIDDEN',
        path: 'captions.translation',
      }),
    ]);
    expect(issues[0]?.hint).toContain('show');
  });

  it('says nothing when show is false: the translation is for the subtitle file only', async () => {
    const fileOnly = { ...SPANISH, show: false };
    expect(await captionIssues(planFor('bilingual', { translation: fileOnly }))).toEqual([]);
    const off = planFor('bilingual', { enabled: false, translation: fileOnly });
    expect(await captionIssues(off)).toEqual([]);
    const noBlock = planFor('billboard-fixture', { translation: fileOnly });
    expect(await captionIssues(noBlock)).toEqual([]);
  });
});

describe('validateStyleSlots: translation unsupported (R1)', () => {
  it('errors when the preset has no second-line design, naming style, preset and a way out', async () => {
    const issues = await captionIssues(
      planFor('bilingual', { preset: 'plain', translation: SPANISH }),
    );
    expect(issues).toEqual([
      {
        severity: 'error',
        code: 'CAPTION_TRANSLATION_UNSUPPORTED',
        path: 'captions.translation',
        message:
          'Caption preset "plain" of style "bilingual" has no second-line (translation) design, so the translation cannot be drawn.',
        hint: 'Pick a preset with a second line (duo), or another style, or set captions.translation.show to false to keep it for the subtitle file only.',
      },
    ]);
  });

  it('names the default preset when the plan names none', async () => {
    const issues = await captionIssues(planFor('bilingual', { translation: SPANISH }));
    expect(issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining('Caption preset "plain" of style "bilingual"'),
    ]);
  });

  it('says when no preset of the style has a second line', async () => {
    const issues = await captionIssues(planFor('billboard-fixture', { translation: SPANISH }));
    expect(issues.map((issue) => [issue.code, issue.hint])).toEqual([
      [
        'CAPTION_TRANSLATION_UNSUPPORTED',
        'No preset of style "billboard-fixture" has a second line yet: pick another style, or set captions.translation.show to false to keep it for the subtitle file only.',
      ],
    ]);
  });

  it('accepts a preset with a second line, and re-checks after a style swap (B24)', async () => {
    const captions = { preset: 'duo', translation: SPANISH };
    expect(await captionIssues(planFor('bilingual', captions))).toEqual([]);
    const swapped = await captionIssues(planFor('billboard-fixture', captions));
    expect(swapped.map((issue) => issue.code)).toEqual([
      'CAPTION_PRESET_UNKNOWN',
      'CAPTION_TRANSLATION_UNSUPPORTED',
    ]);
  });
});

describe('validateStyleSlots: translation length hint', () => {
  it('warns for a segment longer than the preset’s lines × characters per line', async () => {
    // duo: 62 px in the 820 px safe width ≈ 22 characters a line, 2 lines → 44.
    const long = 'Nadie te cuenta nunca esto sobre llevar una pequeña tienda online';
    const translation = {
      lang: 'es',
      segments: [
        { startWord: 0, endWord: 3, text: 'Nadie te dice esto' },
        { startWord: 4, endWord: 7, text: long },
      ],
    };
    const issues = await captionIssues(planFor('bilingual', { preset: 'duo', translation }));
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_TOO_LONG',
        path: 'captions.translation.segments[1]',
      }),
    ]);
    expect(issues[0]?.message).toContain('about 22 per line, up to 2 lines');
  });
});

describe('validateStyleSlots: plans without a translation', () => {
  it('report nothing new on a style with a second-line design', async () => {
    expect(await validate(planFor('bilingual', { preset: 'duo' }), analysis)).toEqual([]);
  });
});
