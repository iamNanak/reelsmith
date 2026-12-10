// Text / Captions: on/off, preset, emphasis and per-word override, the replace dictionary.
// Tweaks are in text-tweaks.ts, the translated second line in text-translation.ts.
import { emphasisEdit } from '../commands.js';
import { field, h, input, section, select } from '../ui/dom.js';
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
import { tweaksSection } from './text-tweaks.js';
import { translationSection } from './text-translation.js';

export function textTab(ctx: InspectorCtx): HTMLElement[] {
  const { plan } = ctx.state;
  if (plan === undefined) return [];
  const toggle = (enabled: boolean) =>
    void ctx.edit(
      one('set_captions_enabled', { enabled }, enabled ? 'Captions on' : 'Captions off'),
    );
  return [
    section('Captions', [
      checkbox('Show captions', plan.captions.enabled, toggle),
      presetField(ctx),
    ]),
    wordSection(ctx),
    tweaksSection(ctx),
    replaceSection(ctx),
    translationSection(ctx),
  ];
}

function presetField(ctx: InspectorCtx): HTMLElement {
  const { plan, assets } = ctx.state;
  const presets = assets?.styles.find((s) => s.id === plan?.style.id)?.captionPresets ?? [];
  const label = (p: (typeof presets)[number]) =>
    p.isDefault === true ? `${p.label} (default)` : p.label;
  const options = [
    { value: '', label: 'Style default' },
    ...presets.map((p) => ({ value: p.id, label: label(p) })),
  ];
  const control = select(options, plan?.captions.preset ?? '');
  control.addEventListener('change', () => {
    if (control.value === '') return;
    void ctx.edit(
      one('set_caption_preset', { preset: control.value }, `Caption preset ${control.value}`),
    );
  });
  return field(
    'Preset',
    control,
    presets.length === 0 ? 'This style lists no caption presets.' : undefined,
  );
}

function wordSection(ctx: InspectorCtx): HTMLElement {
  const { plan, analysis } = ctx.state;
  const word = anchorOrPlayhead(ctx)?.startWord;
  const override = plan?.captions.overrides.find((o) => o.word === word);
  const text = input({ placeholder: 'Shown instead of the word', value: override?.text ?? '' });
  const emphasised = word !== undefined && plan?.captions.emphasis.includes(word) === true;
  const emphasise = () => {
    if (plan !== undefined && analysis !== undefined && word !== undefined) {
      void ctx.edit(emphasisEdit(plan, analysis.transcript.words, word));
    }
  };
  const setOverride = () => {
    const value = text.value.trim();
    if (word === undefined || value === '') return;
    void ctx.edit(
      one(
        'set_caption_override',
        { word, text: value },
        `Show “${value}” for word ${String(word)}`,
      ),
    );
  };
  const clearOverride = () => {
    if (word !== undefined)
      void ctx.edit(
        one('clear_caption_override', { word }, `Clear override on word ${String(word)}`),
      );
  };
  return section('Selected word', [
    selectionNote(ctx.state),
    textButton(emphasised ? 'Remove emphasis' : 'Emphasise', emphasise),
    field('Override text', text),
    h('div', { class: 'btn-row' }, [
      textButton('Set override', setOverride),
      textButton('Clear override', clearOverride),
    ]),
  ]);
}

function replaceSection(ctx: InspectorCtx): HTMLElement {
  const rules = ctx.state.plan?.captions.replace ?? [];
  const from = input({ placeholder: 'Heard as, e.g. Wicked Club' });
  const to = input({ placeholder: 'Write as, e.g. Wiki Club' });
  const add = () => {
    const [a, b] = [from.value.trim(), to.value.trim()];
    if (a !== '' && b !== '')
      void ctx.edit(one('set_caption_replace', { from: a, to: b }, `Replace “${a}” with “${b}”`));
  };
  const row = (r: (typeof rules)[number]) =>
    listRow(
      [h('span', { text: `${r.from} → ${r.to}` })],
      [
        iconButton({
          icon: 'trash',
          label: `Remove ${r.from}`,
          onClick: () =>
            void ctx.edit(
              one('clear_caption_replace', { from: r.from }, `Stop replacing “${r.from}”`),
            ),
        }),
      ],
    );
  return section('Replace everywhere', [
    rules.length === 0
      ? emptyNote(
          'Fix a misheard word or name everywhere it is spoken (captions and featured text).',
        )
      : h('ul', { class: 'list' }, rules.map(row)),
    field('From', from),
    field('To', to),
    textButton('Add replacement', add),
  ]);
}
