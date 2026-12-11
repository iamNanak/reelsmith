// The brand kit form: its controls, and reading them back into a kit.
import { trackLabel } from '../install-text.js';
import type { InspectorCtx } from '../inspector/context.js';
import { h, input, select } from '../ui/dom.js';
import type { BrandKitView } from './producer-api.js';
import { parseVocabulary, vocabularyText } from './pure.js';

export interface BrandForm {
  readonly kit: BrandKitView;
  readonly name: HTMLInputElement;
  readonly colours: HTMLInputElement[];
  readonly logo: HTMLInputElement;
  readonly intro: HTMLInputElement;
  readonly outro: HTMLInputElement;
  readonly music: HTMLSelectElement;
  readonly gain: HTMLInputElement;
  readonly preset: HTMLSelectElement;
  readonly fonts: HTMLSelectElement;
  readonly vocabulary: HTMLTextAreaElement;
  applyToNew: boolean;
}

const EMPTY: BrandKitView = {
  name: 'My brand',
  colours: [],
  fontIds: [],
  vocabulary: [],
  applyToNew: false,
};
const SWATCHES = 4;

function optionsOf(ctx: InspectorCtx) {
  const assets = ctx.state.assets;
  const style = assets?.styles.find((s) => s.id === ctx.state.plan?.style.id) ?? assets?.styles[0];
  const none = { value: '', label: 'Keep the reel’s' };
  return {
    music: [
      none,
      ...(assets?.musicTracks ?? []).map((t) => ({
        value: t.id,
        label: trackLabel(t),
      })),
    ],
    presets: [none, ...(style?.captionPresets ?? []).map((p) => ({ value: p.id, label: p.label }))],
    fonts: (assets?.downloads ?? [])
      .filter((d) => d.kind === 'font')
      .map((d) => ({ value: d.id, label: d.title })),
  };
}

function multiSelect(options: { value: string; label: string }[], chosen: readonly string[]) {
  const node = select(options);
  node.multiple = true;
  node.size = Math.min(5, Math.max(2, options.length));
  for (const opt of node.options) opt.selected = chosen.includes(opt.value);
  return node;
}

const text = (value: string | undefined, placeholder: string) =>
  input({ value: value ?? '', placeholder, autocomplete: 'off', spellcheck: false });

export function brandFields(ctx: InspectorCtx): BrandForm {
  const kit = ctx.state.brandKit ?? EMPTY;
  const o = optionsOf(ctx);
  const colours = Array.from({ length: SWATCHES }, (_, i) =>
    input({
      type: 'color',
      value: kit.colours[i] ?? '#000000',
      'aria-label': `Brand colour ${String(i + 1)}`,
      'data-set': kit.colours[i] === undefined ? 'no' : 'yes',
    }),
  );
  for (const c of colours)
    c.addEventListener('input', () => {
      c.dataset['set'] = 'yes';
    });
  return {
    kit,
    name: text(kit.name, 'My brand'),
    colours,
    logo: text(kit.logoPath, '/Users/you/Pictures/logo.png'),
    intro: text(kit.introPath, '/Users/you/Movies/intro.mp4'),
    outro: text(kit.outroPath, '/Users/you/Movies/outro.mp4'),
    music: select(o.music, kit.musicTrackId ?? ''),
    gain: input({ type: 'number', min: -30, max: 0, step: 1, value: kit.musicGainDb ?? '' }),
    preset: select(o.presets, kit.captionPreset ?? ''),
    fonts: multiSelect(o.fonts, kit.fontIds),
    vocabulary: h('textarea', {
      class: 'input',
      rows: 3,
      placeholder: 'reel smith = Reelsmith',
      text: vocabularyText(kit.vocabulary),
    }),
    applyToNew: kit.applyToNew,
  };
}

export function colourRow(f: BrandForm): HTMLElement {
  return h('div', { class: 'swatches' }, f.colours);
}

function optional(key: string, value: string): Record<string, string> {
  return value.trim() === '' ? {} : { [key]: value.trim() };
}

export function readKit(f: BrandForm): BrandKitView {
  const gain = f.gain.value.trim() === '' ? {} : { musicGainDb: Number(f.gain.value) };
  return {
    name: f.name.value.trim() === '' ? 'My brand' : f.name.value.trim(),
    colours: f.colours.filter((c) => c.dataset['set'] === 'yes').map((c) => c.value),
    fontIds: [...f.fonts.selectedOptions].map((o) => o.value),
    vocabulary: parseVocabulary(f.vocabulary.value),
    applyToNew: f.applyToNew,
    ...optional('logoPath', f.logo.value),
    ...optional('introPath', f.intro.value),
    ...optional('outroPath', f.outro.value),
    ...optional('musicTrackId', f.music.value),
    ...optional('captionPreset', f.preset.value),
    ...gain,
  };
}
