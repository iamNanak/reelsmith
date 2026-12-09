import {
  err,
  ok,
  type CaptionTranslation,
  type CaptionTranslationSegment,
  type EditPlan,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import { itemNotFound } from '../edit-issues.js';
import { prepareEdit } from '../slice-command.js';

/**
 * Commands on `captions.translation`, the second, translated caption line the user's agent
 * writes. Segments are addressed by their transcript word range (start word), like the rest of
 * the captions. All go through the captions slice, so undo and redo come for free.
 */
type EditResult = Result<EditCommand, PlanIssue[]>;
type Captions = EditPlan['captions'];
type Segment = CaptionTranslationSegment;

const SEGMENTS_PATH = 'captions.translation.segments';

function error(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'error', code, path, ...text };
}

function rangeText(range: { readonly startWord: number; readonly endWord: number }): string {
  return `${String(range.startWord)}–${String(range.endWord)}`;
}

/** The captions without the `translation` key (not `translation: undefined`). */
function withoutTranslation(captions: Captions): Captions {
  return Object.fromEntries(
    Object.entries(captions).filter(([key]) => key !== 'translation'),
  ) as Captions;
}

/**
 * The captions with this translation. `show: true` is the same as no `show` (drawn), so the key
 * is dropped: hiding then showing gives back the original plan and planId.
 */
function withTranslation(plan: EditPlan, translation: CaptionTranslation): Captions {
  if (translation.show !== true) return { ...plan.captions, translation };
  const { lang, segments } = translation;
  return { ...plan.captions, translation: { lang, segments } };
}

/**
 * Replaces the whole translation: its language and every segment. `show` is replaced when given;
 * without it the current `show` is kept, so a file-only translation (`show: false`) stays file-only.
 */
export function setCaptionTranslations(plan: EditPlan, options: CaptionTranslation): EditResult {
  const count = options.segments.length;
  const show = options.show ?? plan.captions.translation?.show;
  const translation = show === undefined ? options : { ...options, show };
  return prepareEdit(plan, {
    key: 'captions',
    value: withTranslation(plan, translation),
    description: `Set the ${options.lang} translation (${String(count)} segment${count === 1 ? '' : 's'})`,
  });
}

function overlapping(segments: readonly Segment[], range: Segment): Segment[] {
  const same = (s: Segment) => s.startWord === range.startWord && s.endWord === range.endWord;
  return segments.filter(
    (s) => !same(s) && s.startWord <= range.endWord && s.endWord >= range.startWord,
  );
}

function overlapIssue(range: Segment, others: readonly Segment[]): PlanIssue {
  return error('CAPTION_TRANSLATION_OVERLAP', SEGMENTS_PATH, {
    message: `Words ${rangeText(range)} overlap the translation of words ${others.map(rangeText).join(', ')}.`,
    hint: 'Clear those segments first, or give a range that shares no word with them.',
  });
}

/** The translation's language for a new segment, or why it cannot be had. */
function langFor(
  current: CaptionTranslation | undefined,
  lang: string | undefined,
): Result<string, PlanIssue[]> {
  if (current === undefined && lang === undefined) {
    return err([
      error('CAPTION_TRANSLATION_LANG_MISSING', 'captions.translation.lang', {
        message: 'The plan has no translation yet, so its language is not known.',
        hint: 'Give lang (a language code such as "en" or "hi") with the first segment.',
      }),
    ]);
  }
  if (current !== undefined && lang !== undefined && lang !== current.lang) {
    return err([
      error('CAPTION_TRANSLATION_LANG_MISMATCH', 'captions.translation.lang', {
        message: `The translation is in "${current.lang}", not "${lang}"; one plan has one translation language.`,
        hint: 'Leave lang out, or replace the whole translation to change its language.',
      }),
    ]);
  }
  return ok(lang ?? current?.lang ?? '');
}

/**
 * Adds one translated segment, or changes the text of the segment with the same word range.
 * A range that shares a word with any other segment is refused (CAPTION_TRANSLATION_OVERLAP).
 * `lang` is needed when the plan has no translation yet; otherwise it must match the translation's.
 */
export function setCaptionTranslation(
  plan: EditPlan,
  options: Segment & { readonly lang?: string },
): EditResult {
  const { startWord, endWord, text } = options;
  const range = { startWord, endWord, text };
  const current = plan.captions.translation;
  const lang = langFor(current, options.lang);
  if (!lang.ok) return lang;
  const segments = current?.segments ?? [];
  const others = overlapping(segments, range);
  if (others.length > 0) return err([overlapIssue(range, others)]);
  const kept = segments.filter((s) => s.startWord !== startWord || s.endWord !== endWord);
  const next = [...kept, range].sort((a, b) => a.startWord - b.startWord);
  return prepareEdit(plan, {
    key: 'captions',
    value: withTranslation(plan, { ...current, lang: lang.value, segments: next }),
    description: `Set the translation of words ${rangeText(range)}`,
  });
}

/** Removes the segment that starts at `startWord`; the last one takes the translation with it. */
export function clearCaptionTranslation(
  plan: EditPlan,
  options: { readonly startWord: number },
): EditResult {
  const current = plan.captions.translation;
  const segments = current?.segments ?? [];
  const segment = segments.find((s) => s.startWord === options.startWord);
  if (current === undefined || segment === undefined) {
    const known = segments.map((s) => String(s.startWord));
    const id = String(options.startWord);
    const issue = itemNotFound({ path: SEGMENTS_PATH, noun: 'translation segment', id, known });
    return err([{ ...issue, message: `No translation segment starts at word ${id}.` }]);
  }
  const rest = segments.filter((s) => s !== segment);
  return prepareEdit(plan, {
    key: 'captions',
    value:
      rest.length === 0
        ? withoutTranslation(plan.captions)
        : withTranslation(plan, { ...current, segments: rest }),
    description: `Cleared the translation of words ${rangeText(segment)}`,
  });
}

/** Removes the whole translation (no second line, nothing for a subtitle file). */
export function clearCaptionTranslations(plan: EditPlan): EditResult {
  return prepareEdit(plan, {
    key: 'captions',
    value: withoutTranslation(plan.captions),
    description: 'Cleared the translation',
  });
}

/** Draws the translation on the video (`show: true`) or keeps it for the subtitle file only. */
export function setCaptionTranslationShow(
  plan: EditPlan,
  options: { readonly show: boolean },
): EditResult {
  const current = plan.captions.translation;
  if (current === undefined) {
    return err([
      error('CAPTION_TRANSLATION_MISSING', 'captions.translation', {
        message: 'The plan has no translation to show or hide.',
        hint: 'Add the translation first (all segments with their lang).',
      }),
    ]);
  }
  return prepareEdit(plan, {
    key: 'captions',
    value: withTranslation(plan, { ...current, show: options.show }),
    description: options.show
      ? 'Translation drawn on the video'
      : 'Translation kept for the subtitle file only (not drawn)',
  });
}
