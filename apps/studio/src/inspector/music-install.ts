// Install buttons for music: size on the button, then progress with Cancel, or the error with Retry.
import { cancelInstall, startInstall } from '../install-jobs.js';
import {
  formatMb,
  installKey,
  musicDownloadBytes,
  type InstallRun,
  type InstallSelection,
} from '../install-text.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import type { InspectorCtx } from './context.js';

function runningAny(ctx: InspectorCtx): boolean {
  return ctx.state.installs.some((r) => r.error === undefined);
}

function disabledButton(label: string, disabled: boolean, onClick: () => void): HTMLElement {
  const button = textButton(label, onClick);
  if (disabled) button.disabled = true;
  return button;
}

function runView(ctx: InspectorCtx, run: InstallRun): HTMLElement {
  const sel = run.selection;
  if (run.error !== undefined) {
    return h('div', { class: 'install-run' }, [
      h('span', { class: 'muted', role: 'alert', text: run.error }),
      textButton('Retry', () => void startInstall(ctx.store, sel)),
    ]);
  }
  return h('div', { class: 'install-run' }, [
    h('progress', { max: 100, value: run.percent }),
    h('span', { class: 'muted', text: run.stage }),
    textButton('Cancel', () => void cancelInstall(ctx.store, run.key)),
  ]);
}

function controls(ctx: InspectorCtx, sel: InstallSelection, label: string): HTMLElement {
  const run = ctx.state.installs.find((r) => r.key === installKey(sel));
  if (run !== undefined) return runView(ctx, run);
  const busy = runningAny(ctx);
  return disabledButton(label, busy, () => void startInstall(ctx.store, sel));
}

/** Button, progress with Cancel, or error with Retry for one music track; null once installed. */
export function musicInstallControls(ctx: InspectorCtx, trackId: string): HTMLElement {
  const track = ctx.state.assets?.musicTracks.find((t) => t.id === trackId);
  const sel = { ids: [`music:${trackId}`] };
  const run = ctx.state.installs.find((r) => r.key === installKey(sel));
  if (track === undefined || (track.installed && run === undefined)) return h('span');
  return controls(ctx, sel, `Install (${formatMb(track.sizeBytes)})`);
}

/** One button for every music track still to fetch; null when nothing is left. */
export function installAllMusic(ctx: InspectorCtx): HTMLElement | null {
  const assets = ctx.state.assets;
  const sel = { kind: 'music', all: true };
  const running = ctx.state.installs.some((r) => r.key === installKey(sel));
  if (assets === undefined || (!running && musicDownloadBytes(assets) === 0)) return null;
  return controls(ctx, sel, `Install all music (${formatMb(musicDownloadBytes(assets))})`);
}
