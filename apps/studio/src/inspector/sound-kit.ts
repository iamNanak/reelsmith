// The CC0 sound kit by category: hear a sound, set its level against the voice, add it at the
// playhead (one revise). The mix puts each sound at its role's level under the voice; the
// level here trims that (-6 dB is the kit's own balance).
import { nextId } from '../plan-slots.js';
import { sfxUrl } from '../feature-api.js';
import { h, input } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import type { InspectorCtx } from './context.js';
import { one } from './context.js';
import { kitCategories, levelWords } from './feature-model.js';
import { refresh, segmented } from './panel-kit.js';

type Sound = NonNullable<InspectorCtx['state']['assets']>['sounds'][number];

const kit: { category: string; chosen?: string; gainDb: number } = { category: 'all', gainDb: -6 };
let player: HTMLAudioElement | undefined;

function play(id: string): void {
  player?.pause();
  player = new Audio(sfxUrl(id));
  player.volume = Math.min(1, 10 ** (kit.gainDb / 20) * 2);
  void player.play().catch(() => undefined);
}

function soundRow(ctx: InspectorCtx, s: Sound): HTMLElement {
  const on = s.id === kit.chosen;
  const name = h('button', {
    type: 'button',
    class: 'kit-name',
    'aria-pressed': String(on),
    text: s.title === '' ? s.id : s.title,
  });
  name.addEventListener('click', () => {
    kit.chosen = s.id;
    play(s.id);
    refresh(ctx.store);
  });
  return h('li', { class: on ? 'kit-row is-on' : 'kit-row' }, [
    iconButton({
      icon: 'play',
      label: `Play ${s.title}`,
      onClick: () => {
        play(s.id);
      },
    }),
    name,
    h('span', {
      class: 'mono muted',
      text: s.durationMs === undefined ? '' : `${(s.durationMs / 1000).toFixed(1)} s`,
    }),
  ]);
}

function levelField(): HTMLElement {
  const label = h('label', { text: `Level against the voice: ${levelWords(kit.gainDb)}` });
  const range = input({
    type: 'range',
    min: -30,
    max: 0,
    step: 1,
    value: kit.gainDb,
    'aria-label': 'Level against the voice (dB)',
  });
  const out = h('output', { class: 'mono', text: `${String(kit.gainDb)} dB` });
  range.addEventListener('input', () => {
    kit.gainDb = Number(range.value);
    out.textContent = `${range.value} dB`;
    label.textContent = `Level against the voice: ${levelWords(kit.gainDb)}`;
  });
  return h('div', { class: 'field' }, [label, h('div', { class: 'slider' }, [range, out])]);
}

export function soundKit(ctx: InspectorCtx): HTMLElement[] {
  const sounds = (ctx.state.assets?.sounds ?? []).filter((s) => s.aliasOf === undefined);
  const categories = kitCategories(sounds);
  const shown = kit.category === 'all' ? sounds : sounds.filter((s) => s.category === kit.category);
  const add = () => {
    if (kit.chosen === undefined) return;
    const id = nextId(
      'sfx',
      (ctx.state.plan?.audio.sfx ?? []).map((s) => s.id),
    );
    const atMs = Math.round(ctx.playheadMs());
    const sfx = { id, trackId: kit.chosen, atMs, gainDb: kit.gainDb };
    void ctx.edit(one('add_sfx', { sfx }, `Add ${kit.chosen} at ${(atMs / 1000).toFixed(2)} s`));
  };
  return [
    segmented({
      label: 'Sound category',
      options: [{ value: 'all', label: 'All' }, ...categories.map((c) => ({ value: c, label: c }))],
      value: kit.category,
      onChange: (value) => {
        kit.category = value;
        refresh(ctx.store);
      },
    }),
    h(
      'ul',
      { class: 'kit-list', 'aria-label': 'Sounds' },
      shown.map((s) => soundRow(ctx, s)),
    ),
    levelField(),
    textButton(
      kit.chosen === undefined ? 'Pick a sound first' : `Add ${kit.chosen} at playhead`,
      add,
      kit.chosen === undefined ? '' : 'primary',
    ),
  ];
}
