// Music & SFX: the music bed (track, gain, ducking, fit, fade), installing tracks, and sound
// effects at the playhead.
import type { Sfx } from '@reelsmith/schema';
import { startInstall } from '../install-jobs.js';
import { trackLabel } from '../install-text.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import { emptyNote, listRow, numberValue, one, type InspectorCtx } from './context.js';
import { musicValues, type MusicDraft, type MusicValues } from './form-rules.js';
import { cleanAudioSection } from './audio-clean.js';
import { installAllMusic, musicInstallControls } from './music-install.js';
import { soundKit } from './sound-kit.js';

export function audioTab(ctx: InspectorCtx): HTMLElement[] {
  return [musicSection(ctx), sfxSection(ctx), ...cleanAudioSection(ctx)];
}

interface MusicForm {
  readonly track: HTMLSelectElement;
  readonly gain: HTMLInputElement;
  readonly duck: HTMLInputElement;
  readonly fit: HTMLSelectElement;
  readonly fade: HTMLInputElement;
}

/** Unsaved Music picks, per clip. The tab is redrawn on any change (an install finishing too). */
const musicDraft: { forAnalysis?: string | undefined; values: MusicDraft } = { values: {} };

function draftFor(ctx: InspectorCtx): MusicDraft {
  const id = ctx.state.analysis?.id;
  if (musicDraft.forAnalysis !== id) {
    musicDraft.forAnalysis = id;
    musicDraft.values = {};
  }
  return musicDraft.values;
}

function clearDraft(): void {
  musicDraft.values = {};
}

/** Keeps each pick in the draft as it is made, so a redraw shows it again. */
function remember(f: MusicForm, draft: MusicDraft): void {
  const controls = {
    trackId: f.track,
    gainDb: f.gain,
    duckDb: f.duck,
    fit: f.fit,
    fadeOutMs: f.fade,
  };
  const entries = Object.entries(controls) as [
    keyof MusicValues,
    HTMLInputElement | HTMLSelectElement,
  ][];
  for (const [key, control] of entries)
    control.addEventListener('change', () => {
      draft[key] = control.value;
    });
}

function musicForm(ctx: InspectorCtx): MusicForm {
  const draft = draftFor(ctx);
  const m = musicValues(ctx.state.plan, draft);
  const tracks = ctx.state.assets?.musicTracks ?? [];
  const f: MusicForm = {
    track: select(
      tracks.map((t) => ({ value: t.id, label: trackLabel(t) })),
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
  remember(f, draft);
  return f;
}

function saveMusic(ctx: InspectorCtx, f: MusicForm): void {
  if (f.track.value === '') return;
  clearDraft();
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
  const slot = h('div', { class: 'install-slot' });
  const showInstall = () => {
    slot.replaceChildren(musicInstallControls(ctx, f.track.value));
  };
  f.track.addEventListener('change', showInstall);
  showInstall();
  const remove = () => {
    clearDraft();
    void ctx.edit(one('clear_music', {}, 'Remove the music'));
  };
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
    ]),
    slot,
    installAllMusic(ctx),
    downloads(ctx),
  ]);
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
          onClick: () => void startInstall(ctx.store, { ids: [d.id] }),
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
  return section(`Sound effects (${String(sfx.length)})`, [
    ...soundKit(ctx),
    sfx.length === 0
      ? emptyNote('Drag a sound on the timeline to move it.')
      : h(
          'ul',
          { class: 'list' },
          sfx.map((s) => sfxRow(ctx, s)),
        ),
  ]);
}
