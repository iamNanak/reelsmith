// Keeps the player in step with the preview mode and the render state. Raw: the source clip.
// Final: the latest render (the path the render returned), else the clip. Draft: the draft
// controller owns the source; the clip stands in while the draft is off, blocked or failed.
import type { Player, PlayerSource } from './player/player.js';
import { snapshot } from './player/frame-grab.js';
import { choosePreviewMode } from './player/preview-mode.js';
import type { RenderProgressView } from './player/render-progress.js';
import { timelineOf } from './plan-model.js';
import { watch, type StudioState, type Store } from './store.js';

/** Set by followRender so the mode switch it causes starts the new render playing. */
interface SyncFlags {
  autoplay: boolean;
}

function chosenOutput(state: StudioState) {
  const outputs = state.render.outputs;
  return outputs.find((o) => o.canvas === state.previewCanvas) ?? outputs[0];
}

/** In draft mode the clip shows only while there is no draft to show. */
function draftFallsBack(state: StudioState): boolean {
  const { status } = state.draft;
  return status === 'off' || status === 'blocked' || status === 'failed';
}

/** Drops the previous swap's pending seek (a newer source replaced it). */
const pendingSeek = new WeakMap<Player, () => void>();

/**
 * Sets a new source at the same moment of the edit: the playhead is read in SOURCE time before
 * the swap and, once the new file has metadata, sought back through the new source's segments
 * (Raw is source time; Final and Draft are output time). A playing video keeps playing.
 */
function swapSource(player: Player, source: PlayerSource | undefined, autoplay: boolean): void {
  const ms = player.sourceMs();
  const playing = !player.video.paused;
  pendingSeek.get(player)?.();
  pendingSeek.delete(player);
  player.setSource(source, autoplay || playing);
  if (source === undefined || !(ms > 0)) return;
  const seek = (): void => {
    pendingSeek.delete(player);
    player.seekSource(ms);
  };
  player.video.addEventListener('loadedmetadata', seek, { once: true });
  pendingSeek.set(player, () => {
    player.video.removeEventListener('loadedmetadata', seek);
  });
}

function showClip(player: Player, state: StudioState): void {
  const clip = state.analysis?.media.path;
  swapSource(player, clip === undefined ? undefined : { path: clip, aspect: 'source' }, false);
}

function showFinal(player: Player, state: StudioState, autoplay: boolean): void {
  const out = chosenOutput(state);
  if (out === undefined) {
    showClip(player, state);
    return;
  }
  const segments = timelineOf(state.render.plan, state.analysis)?.segments;
  swapSource(
    player,
    { path: out.outputPath, aspect: out.canvas, ...(segments === undefined ? {} : { segments }) },
    autoplay,
  );
}

function applySource(player: Player, state: StudioState, autoplay: boolean): void {
  if (state.previewMode === 'final') showFinal(player, state, autoplay);
  else if (state.previewMode === 'raw' || draftFallsBack(state)) showClip(player, state);
}

/** Starts, feeds and ends the develop animation; a finished render switches to Final. */
function followRender(req: { store: Store; player: Player; progress: RenderProgressView }) {
  const { store, player, progress } = req;
  const flags: SyncFlags = { autoplay: false };
  let wasRunning = false;
  watch(
    store,
    (s) => s.render,
    (render) => {
      const running = render.status === 'running';
      if (running && !wasRunning) {
        const src = player.video.currentSrc === '' ? undefined : player.video.currentSrc;
        progress.start({ still: snapshot(player.video), thumbsFrom: src });
      }
      if (running && render.job !== undefined) progress.update(render.job);
      if (!running && wasRunning) {
        const done = render.status === 'done';
        if (done) showNewRender(store, { player, flags });
        progress.end(done ? player.video : undefined);
      }
      wasRunning = running;
    },
  );
  return flags;
}

function showNewRender(store: Store, req: { player: Player; flags: SyncFlags }): void {
  if (store.get().previewMode === 'final') {
    applySource(req.player, store.get(), true);
    return;
  }
  req.flags.autoplay = true;
  choosePreviewMode(store, 'final');
  req.flags.autoplay = false;
}

/**
 * Re-applies the source when the mode, or whether a draft is there to show, changes. Keyed by
 * hand: a store.set made inside another listener (followRender switching to Final) makes the
 * outer set's later listeners see the new state against the old one, so `watch` alone runs twice.
 */
function followMode(store: Store, req: { player: Player; flags: SyncFlags }): void {
  let last = '';
  watch(
    store,
    (s) => `${s.previewMode}|${String(s.previewMode === 'draft' && draftFallsBack(s))}`,
    (key) => {
      if (key === last) return;
      last = key;
      if (store.get().analysis !== undefined)
        applySource(req.player, store.get(), req.flags.autoplay);
    },
  );
}

/** The badge shows the draft's status, only while the Draft mode is on. */
function followBadge(store: Store, player: Player): void {
  watch(
    store,
    (s) => [s.previewMode, s.draft],
    () => {
      const { previewMode, draft } = store.get();
      player.setBadge(previewMode === 'draft' ? (draft.message ?? draft.error) : undefined);
    },
  );
}

export function syncPlayer(req: {
  store: Store;
  player: Player;
  progress: RenderProgressView;
}): void {
  const { store, player } = req;
  watch(
    store,
    (s) => s.analysis,
    (analysis) => {
      if (analysis === undefined) return;
      player.setFps(analysis.media.fps);
      applySource(player, store.get(), false);
    },
  );
  watch(
    store,
    (s) => s.previewCanvas,
    () => {
      const s = store.get();
      if (s.previewMode === 'final' && s.render.outputs.length > 0) applySource(player, s, false);
    },
  );
  const flags = followRender(req);
  followMode(store, { player, flags });
  followBadge(store, player);
}
