// Caption tweaks: lines, size, position, case and the word pop. Empty fields keep the style's value.
import type { CaptionTweaks } from '@reelsmith/schema';
import { field, h, input, section, select } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { numberValue, one, type InspectorCtx } from './context.js';

interface TweakForm {
  readonly lines: HTMLSelectElement;
  readonly chars: HTMLInputElement;
  readonly size: HTMLInputElement;
  readonly bottom: HTMLInputElement;
  readonly upper: HTMLSelectElement;
  readonly popScale: HTMLInputElement;
  readonly popMs: HTMLInputElement;
  readonly spacing: HTMLSelectElement;
}

const DEFAULT = { value: '', label: 'Style default' };

function linesValue(tweaks: CaptionTweaks | undefined): string {
  if (tweaks?.lines === undefined) return '';
  return tweaks.lines === 'word' ? 'word' : String(tweaks.lines.max);
}

const LINE_OPTIONS = [
  DEFAULT,
  { value: 'word', label: 'One word at a time' },
  { value: '1', label: 'One line' },
  { value: '2', label: 'Two lines' },
];
const CASE_OPTIONS = [
  DEFAULT,
  { value: 'true', label: 'UPPERCASE' },
  { value: 'false', label: 'As spoken' },
];
const SPACING_OPTIONS = [
  DEFAULT,
  { value: 'keep', label: 'Keep spacing' },
  { value: 'full', label: 'Full size' },
];

/** Saved tweaks as form strings; '' means the style's value. */
function savedValues(t: CaptionTweaks | undefined) {
  const pop = { scale: '', ms: '', spacing: '', ...t?.pop };
  return {
    chars: typeof t?.lines === 'object' ? t.lines.chars : 18,
    size: t?.sizePx ?? '',
    bottom: t?.bottomY ?? '',
    upper: t?.uppercase === undefined ? '' : String(t.uppercase),
    pop,
  };
}

function tweakForm(t: CaptionTweaks | undefined): TweakForm {
  const v = savedValues(t);
  return {
    lines: select(LINE_OPTIONS, linesValue(t)),
    chars: input({ type: 'number', min: 8, max: 28, value: v.chars }),
    size: input({ type: 'number', min: 1, max: 160, value: v.size }),
    bottom: input({ type: 'number', min: 0, value: v.bottom }),
    upper: select(CASE_OPTIONS, v.upper),
    popScale: input({ type: 'number', min: 1.05, max: 1.2, step: 0.01, value: v.pop.scale }),
    popMs: input({ type: 'number', min: 120, max: 300, step: 10, value: v.pop.ms }),
    spacing: select(SPACING_OPTIONS, v.pop.spacing),
  };
}

function setIf(out: Record<string, unknown>, key: string, value: unknown): void {
  if (value !== undefined && value !== '') out[key] = value;
}

function linesOf(f: TweakForm): unknown {
  if (f.lines.value === '') return undefined;
  if (f.lines.value === 'word') return 'word';
  return { max: Number(f.lines.value), chars: numberValue(f.chars) ?? 18 };
}

/** Only the fields the user set; set_caption_tweaks merges them over earlier tweaks. */
function readTweaks(f: TweakForm): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  setIf(out, 'lines', linesOf(f));
  setIf(out, 'sizePx', numberValue(f.size));
  setIf(out, 'bottomY', numberValue(f.bottom));
  setIf(out, 'uppercase', f.upper.value === '' ? undefined : f.upper.value === 'true');
  const pop: Record<string, unknown> = {};
  setIf(pop, 'scale', numberValue(f.popScale));
  setIf(pop, 'ms', numberValue(f.popMs));
  setIf(pop, 'spacing', f.spacing.value);
  if (Object.keys(pop).length > 0) out['pop'] = pop;
  return out;
}

export function tweaksSection(ctx: InspectorCtx): HTMLElement {
  const f = tweakForm(ctx.state.plan?.captions.tweaks);
  const apply = () =>
    void ctx.edit(one('set_caption_tweaks', { tweaks: readTweaks(f) }, 'Tweak captions'));
  const clear = () => void ctx.edit(one('clear_caption_tweaks', {}, 'Clear caption tweaks'));
  return section('Caption tweaks', [
    field('Lines', f.lines),
    field('Characters per line', f.chars),
    field('Size (px)', f.size),
    field('Bottom Y (px)', f.bottom),
    field('Case', f.upper),
    field('Pop scale', f.popScale),
    field('Pop length (ms)', f.popMs),
    field('Pop spacing', f.spacing),
    h('div', { class: 'btn-row' }, [
      textButton('Apply tweaks', apply, 'primary'),
      textButton('Clear tweaks', clear),
    ]),
  ]);
}
