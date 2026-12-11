// The translated second line under the captions: you write the text per span of words.
import type { CaptionTranslation } from '@reelsmith/schema';
import { field, h, input, section } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  checkbox,
  emptyNote,
  listRow,
  one,
  selectionNote,
  type InspectorCtx,
} from './context.js';

function spokenText(ctx: InspectorCtx, start: number, end: number): string {
  return (ctx.state.analysis?.transcript.words ?? [])
    .slice(start, end + 1)
    .map((w) => w.text)
    .join(' ');
}

function addLine(ctx: InspectorCtx, f: { lang: HTMLInputElement; text: HTMLInputElement }): void {
  const sel = anchorOrPlayhead(ctx);
  const text = f.text.value.trim();
  if (sel === undefined || text === '') return;
  const fields: Record<string, unknown> = { startWord: sel.startWord, endWord: sel.endWord, text };
  if (f.lang.value.trim() !== '') fields['lang'] = f.lang.value.trim();
  const description = `Translate “${spokenText(ctx, sel.startWord, sel.endWord)}”`;
  void ctx.edit(one('set_caption_translation', fields, description));
}

function lines(ctx: InspectorCtx, translation: CaptionTranslation | undefined): HTMLElement {
  const segments = translation?.segments ?? [];
  if (segments.length === 0) return emptyNote('No translated lines yet.');
  const row = (s: (typeof segments)[number]) => {
    const remove = () =>
      void ctx.edit(
        one('clear_caption_translation', { startWord: s.startWord }, 'Remove a translated line'),
      );
    return listRow(
      [
        h('span', { class: 'muted', text: spokenText(ctx, s.startWord, s.endWord) }),
        h('span', { text: s.text }),
      ],
      [iconButton({ icon: 'trash', label: 'Remove this line', onClick: remove })],
    );
  };
  return h('ul', { class: 'list' }, segments.map(row));
}

function controls(ctx: InspectorCtx, translation: CaptionTranslation | undefined): HTMLElement[] {
  if (translation === undefined) return [];
  const show = (on: boolean) =>
    void ctx.edit(
      one(
        'set_caption_translation_show',
        { show: on },
        on ? 'Show the second line' : 'Hide the second line',
      ),
    );
  const clear = () =>
    void ctx.edit(one('clear_caption_translations', {}, 'Remove the second line'));
  return [
    checkbox('Draw it on the video (off: subtitle file only)', translation.show !== false, show),
    textButton('Remove all translated lines', clear, 'danger'),
  ];
}

export function translationSection(ctx: InspectorCtx): HTMLElement {
  const translation = ctx.state.plan?.captions.translation;
  const f = {
    lang: input({ placeholder: 'Language, e.g. hi', value: translation?.lang ?? '' }),
    text: input({ placeholder: 'Translated text for the selected words' }),
  };
  return section('Second line (translation)', [
    selectionNote(ctx.state),
    field('Language', f.lang),
    field('Text', f.text),
    textButton(
      'Add / change for selection',
      () => {
        addLine(ctx, f);
      },
      'primary',
    ),
    lines(ctx, translation),
    ...controls(ctx, translation),
  ]);
}
