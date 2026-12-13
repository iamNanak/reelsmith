// The render "develops" in the preview: a blurred, desaturated still; a glowing scan edge that
// sweeps down with the job's real percent, revealing the sharp colour frame; stage chips; a
// film strip filling underneath; a spring-counted percent. Cross-fade only under reduced motion.
import { animate } from 'motion';
import type { JobView } from '../api.js';
import { h } from '../ui/dom.js';
import { iconButton } from '../ui/icons.js';
import { SPRING, prefersReducedMotion, springNumber } from '../ui/motion.js';
import { grabThumbnails } from './frame-grab.js';
import { STAGES, monotonic, stageIndex, stageOf } from './render-stages.js';
import { endStatusText, type RenderEnd } from './render-end.js';

const STRIP_CELLS = 12;

export interface RenderProgressView {
  start(req: { still: string | undefined; thumbsFrom: string | undefined }): void;
  update(job: JobView): void;
  /** Ends the animation; `reveal` plays the settle of the new video (finished render). */
  /** The render ended: `reveal` is the new video when it succeeded; `result` says how it ended. */
  end(reveal: HTMLVideoElement | undefined, result: RenderEnd): void;
}

interface Elements {
  readonly overlay: HTMLElement;
  readonly base: HTMLImageElement;
  readonly sharp: HTMLImageElement;
  readonly reveal: HTMLElement;
  readonly scan: HTMLElement;
  readonly chips: HTMLElement[];
  readonly number: HTMLElement;
  readonly status: HTMLElement;
  readonly strip: HTMLElement;
}

function buildElements(req: { strip: HTMLElement; onCancel: () => void }): Elements {
  const sharp = h('img', { class: 'develop-sharp', alt: '' });
  const els = {
    base: h('img', { class: 'develop-base', alt: '' }),
    sharp,
    reveal: h('div', { class: 'develop-reveal' }, [sharp]),
    scan: h('div', { class: 'develop-scan', 'aria-hidden': 'true' }),
    chips: STAGES.map((s) => h('li', { class: 'chip', 'data-state': 'pending', text: s.label })),
    number: h('span', { class: 'develop-percent' }, ['0']),
    status: h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' }),
    strip: req.strip,
  };
  const cancel = iconButton({
    icon: 'close',
    label: 'Cancel render',
    onClick: req.onCancel,
    className: 'develop-cancel',
    text: 'Cancel',
  });
  const hud = h('div', { class: 'develop-hud' }, [
    h('ol', { class: 'chips', 'aria-label': 'Render stages' }, els.chips),
    h('div', { class: 'develop-count' }, [
      els.number,
      h('span', { class: 'develop-unit', text: '%' }),
    ]),
    cancel,
    els.status,
  ]);
  const overlay = h('div', { class: 'develop', hidden: true }, [
    els.base,
    els.reveal,
    els.scan,
    hud,
  ]);
  return { ...els, overlay };
}

export function createRenderProgress(req: {
  frame: HTMLElement;
  strip: HTMLElement;
  onCancel: () => void;
}): RenderProgressView {
  const els = buildElements(req);
  req.frame.append(els.overlay);
  const state = { percent: 0, thumbs: new AbortController() };
  const count = springNumber((v) => {
    els.number.textContent = String(Math.round(v));
  });
  return {
    start: (s) => {
      startView(els, s, state);
      count(0);
      moveScan(els, 0);
    },
    update: (job) => {
      state.percent = monotonic(state.percent, job.percent);
      count(state.percent);
      moveScan(els, state.percent);
      setStage(els.chips, stageIndex(stageOf(job.stage, job.state)), els.status);
      lightStrip(els.strip, state.percent);
    },
    end: (video, result) => {
      state.thumbs.abort();
      els.status.textContent = endStatusText(result);
      if (result.status === 'failed') markFailed(els.chips);
      finishView(els, video);
    },
  };
}

function startView(
  els: {
    overlay: HTMLElement;
    base: HTMLImageElement;
    sharp: HTMLImageElement;
    strip: HTMLElement;
    chips: HTMLElement[];
  },
  s: { still: string | undefined; thumbsFrom: string | undefined },
  state: { percent: number; thumbs: AbortController },
): void {
  state.percent = 0;
  state.thumbs.abort();
  state.thumbs = new AbortController();
  els.overlay.classList.toggle('no-still', s.still === undefined);
  if (s.still !== undefined) {
    els.base.src = s.still;
    els.sharp.src = s.still;
  }
  for (const chip of els.chips) chip.dataset['state'] = 'pending';
  els.overlay.hidden = false;
  els.overlay.classList.toggle('calm', prefersReducedMotion());
  animate(els.overlay, { opacity: [0, 1] }, { duration: 0.25 });
  buildStrip(els.strip, s.thumbsFrom, state.thumbs.signal);
}

function moveScan(
  els: { reveal: HTMLElement; sharp: HTMLElement; scan: HTMLElement },
  percent: number,
): void {
  if (prefersReducedMotion()) {
    els.sharp.style.opacity = String(percent / 100);
    return;
  }
  const hidden = 100 - percent;
  animate(els.reveal, { y: `-${String(hidden)}%` }, SPRING);
  animate(els.sharp, { y: `${String(hidden)}%` }, SPRING);
  animate(els.scan, { y: `-${String(hidden)}%`, opacity: percent >= 100 ? 0 : 1 }, SPRING);
}

/** The stage that was running when the render failed shows as failed. */
function markFailed(chips: readonly HTMLElement[]): void {
  const active = chips.find((chip) => chip.dataset['state'] === 'active');
  if (active !== undefined) active.dataset['state'] = 'failed';
}

function setStage(chips: readonly HTMLElement[], active: number, status: HTMLElement): void {
  chips.forEach((chip, i) => {
    let next = 'pending';
    if (i < active) next = 'done';
    else if (i === active) next = 'active';
    if (chip.dataset['state'] === next) return;
    chip.dataset['state'] = next;
    if (next === 'active') {
      status.textContent = `Rendering: ${chip.textContent}`;
      if (!prefersReducedMotion())
        animate(chip, { scale: [0.9, 1] }, { type: 'spring', bounce: 0.2, visualDuration: 0.35 });
    }
  });
}

function buildStrip(strip: HTMLElement, src: string | undefined, signal: AbortSignal): void {
  const cells = Array.from({ length: STRIP_CELLS }, () => h('span', { class: 'strip-cell' }));
  strip.replaceChildren(...cells);
  strip.hidden = false;
  if (src === undefined) return;
  void grabThumbnails({
    src,
    count: STRIP_CELLS,
    signal,
    onThumb: (i, url) => {
      cells[i]?.style.setProperty('background-image', `url("${url}")`);
    },
  }).catch(() => undefined);
}

function lightStrip(strip: HTMLElement, percent: number): void {
  const lit = Math.floor((percent / 100) * STRIP_CELLS);
  [...strip.children].forEach((cell, i) => {
    const on = i < lit;
    if ((cell as HTMLElement).dataset['lit'] === String(on)) return;
    (cell as HTMLElement).dataset['lit'] = String(on);
    if (on && !prefersReducedMotion()) animate(cell, { opacity: [0.2, 1], y: [6, 0] }, SPRING);
  });
}

/** The new video materialises: the still drops back to its blur, then fades as the video settles. */
function finishView(
  els: { overlay: HTMLElement; reveal: HTMLElement; strip: HTMLElement },
  video: HTMLVideoElement | undefined,
): void {
  const hide = () => {
    els.overlay.hidden = true;
    els.strip.hidden = true;
    els.reveal.style.opacity = '';
  };
  if (video !== undefined) animate(els.reveal, { opacity: 0 }, { duration: 0.15 });
  void animate(els.overlay, { opacity: 0 }, { duration: prefersReducedMotion() ? 0.2 : 0.5 }).then(
    hide,
  );
  if (video === undefined) return;
  if (prefersReducedMotion()) {
    animate(video, { opacity: [0, 1] }, { duration: 0.3 });
    return;
  }
  animate(
    video,
    { opacity: [0, 1], scale: [1.06, 1] },
    { type: 'spring', bounce: 0, visualDuration: 0.6 },
  );
}
