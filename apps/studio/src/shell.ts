// The top bar (clip, undo/redo, busy state, Render) and the empty state (open a clip or make a
// story from a script).
import { blankMessage } from './inspector/form-rules.js';
import { linkForm } from './link-form.js';
import { hasSavedLink, type LinkRequest } from './link-jobs.js';
import { downloading, linkControls } from './link-open.js';
import { downloadLabel } from './link-text.js';
import { openDropZone } from './open-drop.js';
import { openErrorView } from './open-error-view.js';
import type { StudioState } from './store.js';
import { currentTheme, otherTheme, setTheme } from './theme.js';
import { field, h, input } from './ui/dom.js';
import { icon, iconButton, textButton } from './ui/icons.js';

export interface ShellHooks {
  readonly undo: () => void;
  readonly redo: () => void;
  readonly render: () => void;
  readonly open: (path: string) => void;
  /** Copies a dropped or picked video in, then opens it like a path. */
  readonly openFile: (file: File) => void;
  /** Tries the last failed open again. */
  readonly retryOpen: () => void;
  readonly story: (req: { script: string; title: string }) => void;
  /** Downloads a YouTube link with the person's own yt-dlp, then opens it like a local clip. */
  readonly openLink: (req: LinkRequest) => void;
  readonly cancelLink: () => void;
  /** Follows a saved download again after its progress stream was lost. */
  readonly reconnectLink: () => void;
  readonly toast: (text: string) => void;
}

export function createTopbar(hooks: ShellHooks) {
  const clip = h('span', { class: 'clip-name' });
  const busy = h('span', { class: 'busy', role: 'status', 'aria-live': 'polite' });
  const undo = iconButton({ icon: 'undo', label: 'Undo', shortcut: '⌘Z', onClick: hooks.undo });
  const redo = iconButton({ icon: 'redo', label: 'Redo', shortcut: '⇧⌘Z', onClick: hooks.redo });
  const render = iconButton({
    icon: 'render',
    label: 'Render',
    shortcut: '⌘R',
    onClick: hooks.render,
    className: 'render-btn',
    text: 'Render',
  });
  const theme = themeButton();
  const element = h('header', { class: 'topbar' }, [
    h('div', { class: 'brand' }, [
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
      h('span', { text: 'Reelsmith Studio' }),
    ]),
    clip,
    h('div', { class: 'top-actions' }, [busy, undo, redo, theme, render]),
  ]);
  return {
    element,
    render: (state: StudioState) => {
      const path = state.analysis?.media.path ?? '';
      clip.textContent = path.split('/').pop() ?? '';
      clip.title = path;
      undo.disabled = !state.history.canUndo;
      redo.disabled = !state.history.canRedo;
      render.disabled = state.plan === undefined || state.render.status === 'running';
      busy.textContent = state.busy ?? '';
      busy.classList.toggle('on', state.busy !== undefined);
    },
  };
}

/** Switches light and dark; the icon shows the theme it switches to. */
function themeButton(): HTMLButtonElement {
  const label = () => `Switch to ${otherTheme(currentTheme())} theme`;
  const button = iconButton({
    icon: currentTheme() === 'light' ? 'moon' : 'sun',
    label: label(),
    className: 'theme-btn',
    onClick: () => {
      setTheme(otherTheme(currentTheme()));
      button.replaceChildren(icon(currentTheme() === 'light' ? 'moon' : 'sun', 16));
      button.setAttribute('aria-label', label());
      button.dataset['tip'] = label();
    },
  });
  return button;
}

const INTRO =
  'Reelsmith analyses it on this computer (transcript, fillers, face), proposes cuts, and you edit from there. Nothing is uploaded. Links are downloaded with your own yt-dlp.';

function openForm(hooks: ShellHooks): HTMLFormElement {
  const path = input({
    placeholder: '/Users/you/Movies/take1.mov',
    'aria-label': 'Clip path',
    autocomplete: 'off',
    spellcheck: false,
  });
  const submit = textButton('Open and analyse', () => undefined, 'primary');
  submit.type = 'submit';
  const form = h('form', { class: 'open-form' }, [field('Clip on this computer', path), submit]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const blank = blankMessage(path.value, 'Type the path of a clip first.');
    if (blank === undefined) hooks.open(path.value.trim());
    else hooks.toast(blank);
  });
  return form;
}

function progressText(state: StudioState, lost: boolean): string {
  if (lost) return 'Lost the download progress.';
  const job = state.analyzeJob;
  if (job === undefined) return 'Starting…';
  if (downloading(state)) return downloadLabel(job);
  return `${job.stage} · ${String(Math.round(job.percent))}%`;
}

function analyzeProgress(hooks: ShellHooks) {
  const fill = h('span', { class: 'fill' });
  const stage = h('p', { class: 'stage' });
  const cancel = textButton('Cancel', hooks.cancelLink);
  const reconnect = textButton('Reconnect', hooks.reconnectLink);
  const element = h('div', { class: 'analyze-progress', hidden: true }, [
    h('div', { class: 'bar' }, [fill]),
    h('div', { class: 'stage-row' }, [stage, h('span', { class: 'btn-row' }, [reconnect, cancel])]),
  ]);
  const render = (state: StudioState): void => {
    const shown = linkControls(state, hasSavedLink());
    element.hidden = !shown.bar;
    cancel.hidden = !shown.cancel;
    reconnect.hidden = !shown.reconnect;
    fill.style.transform = `scaleX(${String((state.analyzeJob?.percent ?? 0) / 100)})`;
    stage.textContent = progressText(state, shown.reconnect);
  };
  return { element, render };
}

export function createEmptyState(hooks: ShellHooks, extra?: HTMLElement) {
  const progress = analyzeProgress(hooks);
  const link = linkForm(hooks);
  const failure = openErrorView(hooks.retryOpen);
  const element = h('section', { class: 'empty', 'aria-label': 'Open a clip' }, [
    h('div', { class: 'empty-card' }, [
      h('div', { class: 'empty-icon' }, [icon('open', 28)]),
      h('h1', { text: 'Open a clip to start' }),
      h('p', { class: 'muted', text: INTRO }),
      failure.element,
      openDropZone(hooks),
      openForm(hooks),
      link.element,
      progress.element,
      extra,
      storyForm(hooks),
    ]),
  ]);
  const render = (state: StudioState): void => {
    element.hidden = state.phase === 'ready' || state.phase === 'picking';
    progress.render(state);
    link.render(state);
    failure.render(state.openError);
  };
  return { element, render };
}

function storyForm(hooks: ShellHooks): HTMLElement {
  const script = h('textarea', {
    class: 'input',
    rows: 3,
    placeholder: 'Words to show, as they should read',
    'aria-label': 'Story script',
  });
  const title = input({ placeholder: 'Title (names the file)', 'aria-label': 'Story title' });
  return h('details', { class: 'story' }, [
    h('summary', { text: 'Or make a story video from a script' }),
    field('Script', script),
    field('Title', title),
    textButton('Make story', () => {
      if (script.value.trim() !== '')
        hooks.story({ script: script.value.trim(), title: title.value.trim() });
    }),
  ]);
}
