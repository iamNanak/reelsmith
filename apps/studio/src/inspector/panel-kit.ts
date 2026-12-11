// Shared pieces for the newer panels: segmented choices, long tool runs with a Cancel button,
// a "what changed" note and a picture picker. Panels keep their own results in module state
// and call refresh() so the inspector draws them again.
import { toast } from '../actions.js';
import { wasCancelled, type LabelledImage } from '../feature-api.js';
import type { Store } from '../store.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { pressFeedback } from '../ui/motion.js';
import type { InspectorCtx } from './context.js';

export function refresh(store: Store): void {
  store.set({ panelTick: store.get().panelTick + 1 });
}

/** A row of mutually exclusive choices (a radio group drawn as one pill). */
export function segmented<T extends string>(req: {
  label: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (value: T) => void;
}): HTMLElement {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': req.label });
  for (const option of req.options) {
    const on = option.value === req.value;
    const button = h('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(on),
      class: on ? 'seg is-on' : 'seg',
      text: option.label,
      title: option.hint,
    });
    button.addEventListener('click', () => {
      if (!on) req.onChange(option.value);
    });
    pressFeedback(button);
    group.append(button);
  }
  return group;
}

interface Run {
  readonly label: string;
  readonly startedAt: number;
  readonly controller: AbortController;
  /** Set by jobs that report progress; the bar then fills instead of sweeping. */
  percent?: number;
  stage?: string;
}

const runs = new Map<string, Run>();

/** A job's own progress, shown in its run row. */
export function setRunProgress(
  store: Store,
  key: string,
  job: { percent: number; stage: string },
): void {
  const run = runs.get(key);
  if (run === undefined) return;
  run.percent = job.percent;
  run.stage = job.stage;
  refresh(store);
}

export function isRunning(key: string): boolean {
  return runs.has(key);
}

/** Runs a long tool call once at a time per key; Cancel aborts it on the server too. */
export async function runLong<T>(
  store: Store,
  req: { key: string; label: string; work: (signal: AbortSignal) => Promise<T> },
): Promise<T | undefined> {
  if (runs.has(req.key)) return undefined;
  const controller = new AbortController();
  runs.set(req.key, { label: req.label, startedAt: Date.now(), controller });
  refresh(store);
  try {
    return await req.work(controller.signal);
  } catch (error) {
    if (wasCancelled(error)) toast(store, `${req.label}: cancelled`);
    else toast(store, error instanceof Error ? error.message : String(error), 'error');
    return undefined;
  } finally {
    runs.delete(req.key);
    refresh(store);
  }
}

/** While a run is going: what it is doing, seconds so far, and Cancel. Null when idle. */
export function runRow(key: string): HTMLElement | null {
  const run = runs.get(key);
  if (run === undefined) return null;
  const time = h('span', { class: 'mono muted' });
  const tick = () => {
    time.textContent = `${String(Math.round((Date.now() - run.startedAt) / 1000))} s`;
  };
  tick();
  const timer = setInterval(() => {
    if (!time.isConnected) clearInterval(timer);
    else tick();
  }, 1000);
  const known = run.percent !== undefined;
  const bar = h('div', {
    class: known ? 'run-bar known' : 'run-bar',
    role: 'progressbar',
    'aria-label': run.label,
    ...(known
      ? { 'aria-valuenow': Math.round(run.percent ?? 0), 'aria-valuemin': 0, 'aria-valuemax': 100 }
      : {}),
  });
  if (known) bar.style.setProperty('--p', `${String(run.percent)}%`);
  const stage = run.stage === undefined || run.stage === '' ? '' : ` · ${run.stage}`;
  return h('div', { class: 'run-row', role: 'status', 'aria-live': 'polite' }, [
    bar,
    h('span', {
      class: 'run-label',
      text: `${run.label}${stage}${known ? ` ${String(Math.round(run.percent ?? 0))}%` : '…'}`,
    }),
    time,
    textButton('Cancel', () => {
      run.controller.abort();
    }),
  ]);
}

/** A short list of plain lines: what an action changed, or what it warns about. */
export function noteList(lines: readonly string[], kind: 'ok' | 'warn' = 'ok'): HTMLElement | null {
  if (lines.length === 0) return null;
  return h(
    'ul',
    { class: `note-list ${kind}` },
    lines.map((line) => h('li', { text: line })),
  );
}

/** Pictures to choose one from; the chosen one is outlined and announced. */
export function picturePicker(req: {
  images: readonly LabelledImage[];
  chosen: string | undefined;
  idOf: (image: LabelledImage) => string;
  onPick: (id: string) => void;
}): HTMLElement {
  return h(
    'div',
    { class: 'pick-grid', role: 'radiogroup', 'aria-label': 'Pictures to choose from' },
    req.images.map((image) => {
      const id = req.idOf(image);
      const on = id === req.chosen;
      const button = h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(on),
          class: on ? 'pick is-on' : 'pick',
          title: image.label,
        },
        [h('img', { src: image.src, alt: image.label, loading: 'lazy' })],
      );
      button.addEventListener('click', () => {
        req.onPick(id);
      });
      pressFeedback(button);
      return button;
    }),
  );
}

/** Which folded parts are open; the inspector redraws often and must not fold them again. */
const opened = new Set<string>();

export function more(title: string, children: readonly HTMLElement[]): HTMLElement {
  const node = h('details', { class: 'insp-more', ...(opened.has(title) ? { open: true } : {}) }, [
    h('summary', { text: title }),
    h('div', { class: 'insp-more-body' }, children),
  ]);
  node.addEventListener('toggle', () => {
    if (node.open) opened.add(title);
    else opened.delete(title);
  });
  return node;
}

export { secs } from './feature-model.js';

export function words(ctx: InspectorCtx, from: number, to: number): string {
  return (ctx.state.analysis?.transcript.words ?? [])
    .slice(from, to + 1)
    .map((w) => w.text)
    .join(' ');
}
