import type { CaptionTranslation, EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { richPlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import {
  clearCaptionTranslation,
  clearCaptionTranslations,
  setCaptionTranslation,
  setCaptionTranslations,
  setCaptionTranslationShow,
} from './caption-translation.command.js';
import { swapStyle } from './style.command.js';

const SPANISH: CaptionTranslation = {
  lang: 'es',
  segments: [
    { startWord: 0, endWord: 3, text: 'Nadie te dice esto' },
    { startWord: 8, endWord: 9, text: 'Tu primer' },
  ],
};

function translated(translation: CaptionTranslation = SPANISH): EditPlan {
  const plan = richPlan();
  return { ...plan, captions: { ...plan.captions, translation } };
}

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.apply(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function codes(result: Result<unknown, PlanIssue[]>): string[] {
  return result.ok ? [] : result.error.map((issue) => issue.code);
}

describe('setCaptionTranslations (replace all)', () => {
  it('sets the whole translation and describes it in plain words', () => {
    const plan = richPlan();
    const command = setCaptionTranslations(plan, SPANISH);
    expect(command.ok && command.value.description).toBe('Set the es translation (2 segments)');
    expect(applied(plan, command).captions.translation).toEqual(SPANISH);
  });

  it('replaces every earlier segment, and keeps show when given', () => {
    const plan = translated();
    const next = { lang: 'en', segments: [{ startWord: 4, endWord: 7, text: 'about a store' }] };
    const after = applied(plan, setCaptionTranslations(plan, { ...next, show: false }));
    expect(after.captions.translation).toEqual({ ...next, show: false });
  });

  it('keeps an existing show: false when show is not given (still file-only)', () => {
    const plan = applied(translated(), setCaptionTranslationShow(translated(), { show: false }));
    const next = { lang: 'es', segments: [{ startWord: 0, endWord: 3, text: 'Nadie lo dice' }] };
    const after = applied(plan, setCaptionTranslations(plan, next));
    expect(after.captions.translation).toEqual({ ...next, show: false });
  });

  it('draws again when show: true is given over show: false (the key is dropped)', () => {
    const plan = applied(translated(), setCaptionTranslationShow(translated(), { show: false }));
    const after = applied(plan, setCaptionTranslations(plan, { ...SPANISH, show: true }));
    expect(after).toEqual(translated());
  });

  it('reports schema problems with their path, and NO_CHANGE for the same translation', () => {
    const plan = translated();
    expect(codes(setCaptionTranslations(plan, SPANISH))).toEqual(['NO_CHANGE']);
    const backwards = setCaptionTranslations(plan, {
      lang: 'es',
      segments: [{ startWord: 5, endWord: 2, text: 'x' }],
    });
    expect(backwards.ok ? [] : backwards.error.map((issue) => issue.path)).toEqual([
      'captions.translation.segments[0]',
    ]);
  });
});

describe('setCaptionTranslation (one segment)', () => {
  it('adds a segment in word order', () => {
    const plan = translated();
    const command = setCaptionTranslation(plan, { startWord: 4, endWord: 7, text: 'sobre' });
    expect(command.ok && command.value.description).toBe('Set the translation of words 4–7');
    expect(applied(plan, command).captions.translation?.segments.map((s) => s.startWord)).toEqual([
      0, 4, 8,
    ]);
  });

  it('replaces the text of the segment with the same range', () => {
    const plan = translated();
    const after = applied(
      plan,
      setCaptionTranslation(plan, { startWord: 8, endWord: 9, text: 'Tus primeros' }),
    );
    expect(after.captions.translation?.segments).toEqual([
      SPANISH.segments[0],
      { startWord: 8, endWord: 9, text: 'Tus primeros' },
    ]);
  });

  it('refuses a segment that overlaps others, listing them', () => {
    const result = setCaptionTranslation(translated(), { startWord: 2, endWord: 8, text: 'x' });
    expect(result.ok ? [] : result.error).toEqual([
      {
        severity: 'error',
        code: 'CAPTION_TRANSLATION_OVERLAP',
        path: 'captions.translation.segments',
        message: 'Words 2–8 overlap the translation of words 0–3, 8–9.',
        hint: 'Clear those segments first, or give a range that shares no word with them.',
      },
    ]);
  });

  it('needs a lang when the plan has no translation yet, and starts one with it', () => {
    const plan = richPlan();
    const segment = { startWord: 0, endWord: 3, text: 'Nadie te dice esto' };
    expect(codes(setCaptionTranslation(plan, segment))).toEqual([
      'CAPTION_TRANSLATION_LANG_MISSING',
    ]);
    const after = applied(plan, setCaptionTranslation(plan, { ...segment, lang: 'es' }));
    expect(after.captions.translation).toEqual({ lang: 'es', segments: [segment] });
  });

  it('refuses a lang other than the translation’s own', () => {
    const result = setCaptionTranslation(translated(), {
      startWord: 4,
      endWord: 7,
      text: 'about',
      lang: 'en',
    });
    expect(codes(result)).toEqual(['CAPTION_TRANSLATION_LANG_MISMATCH']);
    const same = setCaptionTranslation(translated(), {
      startWord: 4,
      endWord: 7,
      text: 'sobre',
      lang: 'es',
    });
    expect(same.ok).toBe(true);
  });
});

describe('clearing translations', () => {
  it('clears one segment by its start word', () => {
    const plan = translated();
    const command = clearCaptionTranslation(plan, { startWord: 8 });
    expect(command.ok && command.value.description).toBe('Cleared the translation of words 8–9');
    expect(applied(plan, command).captions.translation?.segments).toEqual([SPANISH.segments[0]]);
  });

  it('drops the translation when its last segment goes', () => {
    const plan = translated({ lang: 'es', segments: [{ startWord: 0, endWord: 1, text: 'Hola' }] });
    const after = applied(plan, clearCaptionTranslation(plan, { startWord: 0 }));
    expect('translation' in after.captions).toBe(false);
  });

  it('reports an unknown start word with the starts that exist', () => {
    const result = clearCaptionTranslation(translated(), { startWord: 5 });
    expect(result.ok ? [] : result.error).toEqual([
      expect.objectContaining({
        code: 'ITEM_NOT_FOUND',
        path: 'captions.translation.segments',
        message: 'No translation segment starts at word 5.',
        hint: 'Use one of: 0, 8.',
      }),
    ]);
  });

  it('clears the whole translation, and says NO_CHANGE when there is none', () => {
    const plan = translated();
    const command = clearCaptionTranslations(plan);
    expect(command.ok && command.value.description).toBe('Cleared the translation');
    expect('translation' in applied(plan, command).captions).toBe(false);
    expect(codes(clearCaptionTranslations(richPlan()))).toEqual(['NO_CHANGE']);
  });
});

describe('setCaptionTranslationShow', () => {
  it('keeps the translation for the subtitle file only, and draws it again', () => {
    const plan = translated();
    const hide = setCaptionTranslationShow(plan, { show: false });
    expect(hide.ok && hide.value.description).toBe(
      'Translation kept for the subtitle file only (not drawn)',
    );
    const hidden = applied(plan, hide);
    expect(hidden.captions.translation).toEqual({ ...SPANISH, show: false });
    const shown = applied(hidden, setCaptionTranslationShow(hidden, { show: true }));
    expect(shown).toEqual(plan);
    expect(shown.captions.translation && 'show' in shown.captions.translation).toBe(false);
  });

  it('drops show: true when replacing all, so the plan matches one without it', () => {
    const plan = richPlan();
    const after = applied(plan, setCaptionTranslations(plan, { ...SPANISH, show: true }));
    expect(after).toEqual(translated());
  });

  it('needs a translation first', () => {
    expect(codes(setCaptionTranslationShow(richPlan(), { show: false }))).toEqual([
      'CAPTION_TRANSLATION_MISSING',
    ]);
  });
});

describe('translations in the history (B23, B24)', () => {
  it('undo and redo restore the captions slice', () => {
    const plan = richPlan();
    const set = setCaptionTranslations(plan, SPANISH);
    if (!set.ok) throw new Error(JSON.stringify(set.error));
    const withSpanish = applied(plan, set);
    const add = setCaptionTranslation(withSpanish, { startWord: 4, endWord: 7, text: 'y' });
    if (!add.ok) throw new Error(JSON.stringify(add.error));
    const added = applied(withSpanish, add);
    const undone = add.value.undo(added);
    expect(undone.ok && undone.value.captions.translation).toEqual(SPANISH);
    const first = set.value.undo(withSpanish);
    expect(first.ok && 'translation' in first.value.captions).toBe(false);
    const redone = set.value.apply(plan);
    expect(redone.ok && redone.value.captions.translation).toEqual(SPANISH);
  });

  it('a style swap keeps the translation', () => {
    const plan = translated();
    const swapped = applied(plan, swapStyle(plan, { id: 'mural' }));
    expect(swapped.captions.translation).toEqual(SPANISH);
  });
});
