// Keeps the player and the render animation in step with the render state: the source clip
// before the first render, then the latest render (always the path the render returned).
import type { Player } from './player/player.js';
import { snapshot } from './player/frame-grab.js';
import type { RenderProgressView } from './player/render-progress.js';
import { timelineOf } from './plan-model.js';
import { watch, type StudioState, type Store } from './store.js';

function chosenOutput(state: StudioState) {
  const outputs = state.render.outputs;
  return outputs.find((o) => o.canvas === state.previewCanvas) ?? outputs[0];
}

function applySource(player: Player, state: StudioState, autoplay: boolean): void {
  const out = chosenOutput(state);
  if (out !== undefined) {
    const segments = timelineOf(state.render.plan, state.analysis)?.segments;
    player.setSource(
      { path: out.outputPath, aspect: out.canvas, ...(segments === undefined ? {} : { segments }) },
      autoplay,
    );
    return;
  }
  const clip = state.analysis?.media.path;
  player.setSource(clip === undefined ? undefined : { path: clip, aspect: 'source' });
}

/** Starts, feeds and ends the develop animation as the render state moves. */
function followRender(req: { store: Store; player: Player; progress: RenderProgressView }): void {
  const { store, player, progress } = req;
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
        if (done) applySource(player, store.get(), true);
        progress.end(done ? player.video : undefined);
      }
      wasRunning = running;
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
      if (store.get().render.outputs.length > 0) applySource(player, store.get(), false);
    },
  );
  followRender(req);
}
