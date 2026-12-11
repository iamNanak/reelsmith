// The hook card: text, preset, palette, position, until which word, captions under it.
import type { StyleInfo } from '../api.js';
import { hookOf, type HookSlot } from '../plan-slots.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { anchorOrPlayhead, emptyNote, one, type InspectorCtx } from './context.js';

type Preset = StyleInfo['hookPresets'][number];

interface HookForm {
  readonly text: HTMLInputElement;
  readonly preset: HTMLSelectElement;
  readonly palette: HTMLSelectElement;
  readonly position: HTMLSelectElement;
  readonly until: HTMLSelectElement;
  readonly captions: HTMLSelectElement;
}

function presetOptions(presets: readonly Preset[]) {
  return [
    { value: '', label: 'Style default' },
    ...presets.map((p) => ({ value: p.id, label: p.label })),
  ];
}

interface HookDefaults {
  readonly text: string;
  readonly preset: string;
  readonly palette: string;
  readonly position: string;
  readonly untilWord: string;
  readonly captions: string;
}

/** The saved hook as form strings; empty strings mean "use the default". */
function hookDefaults(hook: HookSlot | undefined): HookDefaults {
  const base = { text: '', preset: '', palette: '', position: '', captions: 'hide', ...hook };
  return { ...base, untilWord: hook?.untilWord === undefined ? '' : String(hook.untilWord) };
}

function options(
  first: readonly { value: string; label: string }[],
  names: readonly string[] | undefined,
) {
  return [...first, ...(names ?? []).map((n) => ({ value: n, label: n }))];
}

/** Palette and position names depend on the preset; refilled when it changes. */
function fillPresetFields(
  f: HookForm,
  req: { presets: readonly Preset[]; saved: HookDefaults },
): void {
  const chosen = req.presets.find((p) => p.id === f.preset.value) ?? req.presets[0];
  const palettes = options(
    [
      { value: '', label: 'Preset default' },
      { value: 'captions', label: 'Match captions' },
    ],
    chosen?.palettes,
  );
  const positions = options([{ value: '', label: 'Auto (clear of the face)' }], chosen?.positions);
  f.palette.replaceChildren(...select(palettes, req.saved.palette).children);
  f.position.replaceChildren(...select(positions, req.saved.position).children);
  f.palette.value = req.saved.palette;
  f.position.value = req.saved.position;
}

const CAPTION_OPTIONS = [
  { value: 'hide', label: 'Hide captions under it' },
  { value: 'show', label: 'Show captions too' },
];

function hookForm(
  ctx: InspectorCtx,
  presets: readonly Preset[],
  hook: HookSlot | undefined,
): HookForm {
  const saved = hookDefaults(hook);
  const words = ctx.state.analysis?.transcript.words.slice(0, 80) ?? [];
  const untilOptions = [
    { value: '', label: 'Preset length' },
    ...words.map((w) => ({ value: String(w.i), label: `${String(w.i)}: ${w.text}` })),
  ];
  const f: HookForm = {
    text: input({ placeholder: 'e.g. 3 mistakes I made', value: saved.text, maxlength: 60 }),
    preset: select(presetOptions(presets), saved.preset),
    palette: select([]),
    position: select([]),
    until: select(untilOptions, saved.untilWord),
    captions: select(CAPTION_OPTIONS, saved.captions),
  };
  fillPresetFields(f, { presets, saved });
  f.preset.addEventListener('change', () => {
    fillPresetFields(f, { presets, saved: hookDefaults(undefined) });
  });
  return f;
}

function hookValue(f: HookForm): Record<string, unknown> {
  const value: Record<string, unknown> = { text: f.text.value.trim(), captions: f.captions.value };
  if (f.preset.value !== '') value['preset'] = f.preset.value;
  if (f.palette.value !== '') value['palette'] = f.palette.value;
  if (f.position.value !== '') value['position'] = f.position.value;
  if (f.until.value !== '') value['untilWord'] = Number(f.until.value);
  return value;
}

export function hookSection(ctx: InspectorCtx): HTMLElement {
  const { plan, assets } = ctx.state;
  const hook = plan === undefined ? undefined : hookOf(plan);
  const presets = assets?.styles.find((s) => s.id === plan?.style.id)?.hookPresets ?? [];
  const f = hookForm(ctx, presets, hook);
  const save = () => {
    if (f.text.value.trim() === '') return;
    void ctx.edit(
      one(
        'set_style_slot',
        { slot: 'hook', value: hookValue(f) },
        hook === undefined ? 'Add a hook card' : 'Change the hook card',
      ),
    );
  };
  const untilSelection = () => {
    const sel = anchorOrPlayhead(ctx);
    if (sel !== undefined) f.until.value = String(sel.endWord);
  };
  const remove = () =>
    void ctx.edit(one('clear_style_slot', { slot: 'hook' }, 'Remove the hook card'));
  return section('Hook card', [
    presets.length === 0 ? emptyNote('This style has no hook presets.') : null,
    field('Text', f.text, 'No emoji; a headline that promises the payoff.'),
    field('Preset', f.preset),
    field('Palette', f.palette),
    field('Position', f.position),
    field('Until word', f.until),
    field('Captions', f.captions),
    h('div', { class: 'btn-row' }, [
      textButton(hook === undefined ? 'Add hook' : 'Save hook', save, 'primary'),
      hook === undefined ? null : textButton('Remove hook', remove, 'danger'),
      textButton('Until selection end', untilSelection),
    ]),
  ]);
}
