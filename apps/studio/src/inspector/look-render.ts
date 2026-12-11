// Render looks: emoji pops (auto, plus a pin or a "none" per word), cut transitions and auto
// colour. They are render options, saved per clip and listed in Export › Render.
import { setRenderOptions, TRANSITION_CHOICES, type RenderOptions } from '../render-options.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  checkbox,
  listRow,
  selectionNote,
  type InspectorCtx,
} from './context.js';
import { withOverride } from './feature-model.js';
import { segmented, words } from './panel-kit.js';

const TRANSITION_WORDS: Readonly<Record<string, string>> = {
  none: 'None (straight cuts)',
  auto: 'Auto: a fitting one per cut',
  'flash-white': 'Flash to white',
  'flash-black': 'Flash to black',
  blur: 'Blur',
  push: 'Push',
  'zoom-through': 'Zoom through',
  glitch: 'Glitch',
};

type Override = NonNullable<RenderOptions['emojiOverrides']>[number];

function overrideList(ctx: InspectorCtx, list: readonly Override[]): HTMLElement | null {
  if (list.length === 0) return null;
  const row = (x: Override) =>
    listRow(
      [
        h('strong', { text: x.emoji ?? 'none' }),
        h('span', { class: 'muted', text: `on “${words(ctx, x.word, x.word)}”` }),
      ],
      [
        iconButton({
          icon: 'trash',
          label: `Remove the emoji choice on word ${String(x.word)}`,
          onClick: () => {
            setRenderOptions(ctx.store, { emojiOverrides: list.filter((y) => y.word !== x.word) });
          },
        }),
      ],
    );
  return h('ul', { class: 'list' }, list.map(row));
}

function pinRow(ctx: InspectorCtx, list: readonly Override[]): HTMLElement {
  const word = anchorOrPlayhead(ctx)?.startWord;
  const emoji = input({
    placeholder: '🔥',
    maxlength: 16,
    'aria-label': 'Emoji for this word',
    class: 'input emoji-input',
  });
  const pin = (value: string | null) => {
    if (word === undefined || (value !== null && value.trim() === '')) return;
    const next = { word, emoji: value === null ? null : value.trim() };
    setRenderOptions(ctx.store, { emojiOverrides: withOverride(list, next) });
  };
  return h('div', { class: 'btn-row' }, [
    emoji,
    textButton('Pin on this word', () => {
      pin(emoji.value);
    }),
    textButton('No emoji here', () => {
      pin(null);
    }),
  ]);
}

function emojiSection(ctx: InspectorCtx): HTMLElement {
  const o = ctx.state.renderOptions;
  const list = o.emojiOverrides ?? [];
  return section('Emoji pops', [
    segmented({
      label: 'Emoji pops',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'auto', label: 'Auto', hint: 'Reelsmith picks the key words' },
      ],
      value: o.emojis ?? 'off',
      onChange: (emojis) => {
        setRenderOptions(ctx.store, { emojis });
      },
    }),
    selectionNote(ctx.state),
    pinRow(ctx, list),
    overrideList(ctx, list),
  ]);
}

function transitionSection(ctx: InspectorCtx): HTMLElement {
  const control = select(
    TRANSITION_CHOICES.map((v) => ({ value: v, label: TRANSITION_WORDS[v] ?? v })),
    ctx.state.renderOptions.transitions ?? 'none',
  );
  control.addEventListener('change', () => {
    setRenderOptions(ctx.store, { transitions: control.value as RenderOptions['transitions'] });
  });
  return section('Transitions at cuts', [
    field('Transition', control, 'Only on cuts that change the shot; most cuts stay straight.'),
  ]);
}

function colourSection(ctx: InspectorCtx): HTMLElement {
  const o = ctx.state.renderOptions;
  const on = o.autoColour === 'on';
  const strength = Math.round((o.colourStrength ?? 0.7) * 100);
  const range = input({
    type: 'range',
    min: 0,
    max: 100,
    step: 5,
    value: strength,
    'aria-label': 'Auto colour strength',
  });
  const out = h('output', { class: 'mono', text: `${String(strength)}%` });
  range.addEventListener('input', () => {
    out.textContent = `${range.value}%`;
  });
  range.addEventListener('change', () => {
    setRenderOptions(ctx.store, { colourStrength: Number(range.value) / 100 });
  });
  return section('Auto colour', [
    checkbox('Fix white balance, exposure and contrast from the clip', on, (next) => {
      setRenderOptions(ctx.store, { autoColour: next ? 'on' : 'off' });
    }),
    on ? field('Strength', h('div', { class: 'slider' }, [range, out])) : null,
  ]);
}

export function renderLookSections(ctx: InspectorCtx): HTMLElement[] {
  return [
    h('p', {
      class: 'hint render-note',
      text: 'These apply when you render, and are saved with this clip.',
    }),
    emojiSection(ctx),
    transitionSection(ctx),
    colourSection(ctx),
  ];
}
