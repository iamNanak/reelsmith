// Music & SFX: the music bed (track, gain, ducking, fit, fade), installing tracks, and sound
// effects at the playhead.
import type { Sfx } from '@reelsmith/schema';
import { toast } from '../actions.js';
import { api } from '../api.js';
import { nextId } from '../plan-slots.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import { emptyNote, listRow, numberValue, one, type InspectorCtx } from './context.js';

export function audioTab(ctx: InspectorCtx): HTMLElement[] {
  return [musicSection(ctx), sfxSection(ctx)];
}

interface MusicForm {
  readonly track: HTMLSelectElement;
  readonly gain: HTMLInputElement;
  readonly duck: HTMLInputElement;
  readonly fit: HTMLSelectElement;
  readonly fade: HTMLInputElement;
}

const MUSIC_DEFAULTS = { trackId: '', gainDb: -6, duckDb: 12, fit: 'loop', fadeOutMs: 1500 };

function musicForm(ctx: InspectorCtx): MusicForm {
  const m = { ...MUSIC_DEFAULTS, ...ctx.state.plan?.audio.music };
  const tracks = ctx.state.assets?.musicTracks ?? [];
  const label = (t: (typeof tracks)[number]) =>
    `${t.title}${t.installed ? '' : ' (not installed)'}`;
  return {
    track: select(
      tracks.map((t) => ({ value: t.id, label: label(t) })),
      m.trackId,
    ),
    gain: input({ type: 'number', min: -30, max: 0, step: 1, value: m.gainDb }),
    duck: input({ type: 'number', min: 10, max: 14, step: 1, value: m.duckDb }),
    fit: select(
      [
        { value: 'loop', label: 'Loop' },
        { value: 'trim', label: 'Trim' },
      ],
      m.fit,
    ),
    fade: input({ type: 'number', min: 0, max: 5000, step: 100, value: m.fadeOutMs }),
  };
}

function saveMusic(ctx: InspectorCtx, f: MusicForm): void {
  if (f.track.value === '') return;
  const value = {
    id: ctx.state.plan?.audio.music?.id ?? 'music-1',
    trackId: f.track.value,
    gainDb: numberValue(f.gain) ?? -6,
    duckDb: numberValue(f.duck) ?? 12,
    fit: f.fit.value,
    fadeOutMs: numberValue(f.fade) ?? 1500,
  };
  void ctx.edit(one('set_music', { music: value }, `Music ${f.track.value}`));
}

function musicSection(ctx: InspectorCtx): HTMLElement {
  const music = ctx.state.plan?.audio.music;
  const f = musicForm(ctx);
  const installTrack = () => {
    const t = ctx.state.assets?.musicTracks.find((x) => x.id === f.track.value);
    if (t !== undefined && !t.installed) void install(ctx, `music:${t.id}`);
  };
  const remove = () => void ctx.edit(one('clear_music', {}, 'Remove the music'));
  return section('Music', [
    f.track.options.length === 0 ? emptyNote('No music tracks in the catalogue.') : null,
    field('Track', f.track),
    field('Gain (dB)', f.gain),
    field('Duck under speech (dB)', f.duck, '10–14 dB'),
    field('Fit', f.fit),
    field('Fade out (ms)', f.fade),
    h('div', { class: 'btn-row' }, [
      textButton(
        music === undefined ? 'Add music' : 'Save music',
        () => {
          saveMusic(ctx, f);
        },
        'primary',
      ),
      music === undefined ? null : textButton('Remove music', remove, 'danger'),
      textButton('Install track', installTrack),
    ]),
    downloads(ctx),
  ]);
}

async function install(ctx: InspectorCtx, id: string): Promise<void> {
  ctx.store.set({ busy: `Installing ${id}` });
  const answer = await api.install({ ids: [id] });
  const assets = await api.assets();
  ctx.store.set({ assets, busy: undefined });
  const text = answer.ok ? `Installed ${id}` : (answer.text ?? `Could not install ${id}`);
  toast(ctx.store, text, answer.ok ? 'info' : 'error');
}

function downloads(ctx: InspectorCtx): HTMLElement | null {
  const list = (ctx.state.assets?.downloads ?? []).filter((d) => d.state !== 'installed');
  if (list.length === 0) return null;
  const row = (d: (typeof list)[number]) =>
    listRow(
      [
        h('strong', { text: d.title }),
        h('span', { class: 'muted', text: `${d.kind} · ${d.licence} · ${d.state}` }),
      ],
      [
        iconButton({
          icon: 'download',
          label: `Install ${d.id}`,
          onClick: () => void install(ctx, d.id),
        }),
      ],
    );
  return h('details', { class: 'downloads' }, [
    h('summary', { text: `Optional downloads (${String(list.length)})` }),
    h('ul', { class: 'list' }, list.map(row)),
  ]);
}

function sfxRow(ctx: InspectorCtx, s: Sfx): HTMLElement {
  return listRow(
    [
      h('strong', { text: s.trackId }),
      h('span', {
        class: 'mono',
        text: `${(s.atMs / 1000).toFixed(2)} s · ${String(s.gainDb)} dB`,
      }),
    ],
    [
      iconButton({
        icon: 'trash',
        label: `Remove ${s.id}`,
        onClick: () => void ctx.edit(one('remove_sfx', { id: s.id }, `Remove ${s.trackId}`)),
      }),
    ],
  );
}

function sfxSection(ctx: InspectorCtx): HTMLElement {
  const sfx = ctx.state.plan?.audio.sfx ?? [];
  const sounds = ctx.state.assets?.sounds ?? [];
  const sound = select(
    sounds.map((s) => ({ value: s.id, label: s.title === '' ? s.id : s.title })),
  );
  const gain = input({ type: 'number', min: -30, max: 0, step: 1, value: -6 });
  const add = () => {
    if (sound.value === '') return;
    const id = nextId(
      'sfx',
      sfx.map((s) => s.id),
    );
    const atMs = Math.round(ctx.playheadMs());
    const value = { id, trackId: sound.value, atMs, gainDb: numberValue(gain) ?? -6 };
    void ctx.edit(
      one('add_sfx', { sfx: value }, `Add ${sound.value} at ${(atMs / 1000).toFixed(2)} s`),
    );
  };
  return section(`Sound effects (${String(sfx.length)})`, [
    field('Sound', sound),
    field('Gain (dB)', gain),
    textButton('Add at playhead', add, 'primary'),
    sfx.length === 0
      ? emptyNote('Drag a sound on the timeline to move it.')
      : h(
          'ul',
          { class: 'list' },
          sfx.map((s) => sfxRow(ctx, s)),
        ),
  ]);
}
