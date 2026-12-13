// The multi-track timeline under the preview: ruler, ten tracks, playhead, zoom and scrubbing,
// all in SOURCE time so cuts stay visible and draggable.
import type { TimeRange } from '@reelsmith/schema';
import { animate } from 'motion';
import type { StudioState } from '../store.js';
import { h, on } from '../ui/dom.js';
import { iconButton } from '../ui/icons.js';
import { wordEdges } from './drag.js';
import { fitPxPerMs, msToPx, pxToMs, rubberBand, zoomAnchorPx, zoomAround } from './scale.js';
import { startDrag, type DragContext } from './timeline-drag.js';
import { misheardWords } from '../misheard.js';
import { timelineOf } from '../plan-model.js';
import { beatMarks, sourceBeats } from './beat-marks.js';
import { drawLabels, drawRows, drawRuler, type RowsInput } from './timeline-rows.js';
import { buildTrackItems, type TrackItem } from './tracks.js';

/** Words stay legible: at least 140 px per second when fitting. */
const MIN_READABLE_PX_PER_MS = 0.14;
const HINT =
  'Click a word to cut, emphasise or feature it · C to comment · drag edges to retime (snaps to words) · ⌘-scroll to zoom';

export interface TimelineHooks {
  readonly seek: (sourceMs: number) => void;
  readonly commit: (item: TrackItem, range: TimeRange) => Promise<boolean>;
  readonly itemClick: (item: TrackItem, event: PointerEvent, node: HTMLElement) => void;
  readonly comment: () => void;
}

export interface TimelineView {
  readonly element: HTMLElement;
  render(state: StudioState): void;
  setPlayhead(sourceMs: number): void;
  zoom(factor: number): void;
}

interface ViewState {
  pxPerMs: number;
  durationMs: number;
  items: TrackItem[];
  edges: number[];
  fitted: boolean;
  last: StudioState | undefined;
  playheadMs: number;
}

interface Parts {
  readonly canvas: HTMLElement;
  readonly scroll: HTMLElement;
  readonly playhead: HTMLElement;
}

export function createTimeline(hooks: TimelineHooks): TimelineView {
  const parts = buildParts();
  const view = emptyView();
  const render = (state: StudioState): void => {
    view.last = state;
    fit(view, { state, parts, retry: render });
    drawInto({ state, parts, view });
  };
  const zoom = (factor: number, anchorPx = keyAnchorPx(view, parts.scroll)): void => {
    const next = zoomAround(
      { pxPerMs: view.pxPerMs, scrollLeft: parts.scroll.scrollLeft },
      { factor, anchorPx },
    );
    view.pxPerMs = next.pxPerMs;
    if (view.last !== undefined) render(view.last);
    parts.scroll.scrollLeft = next.scrollLeft;
    // A paused player sends no new time, so the line moves to the new scale here.
    placePlayhead(parts.playhead, view);
  };
  wireCanvas({ parts, view, hooks, zoom });
  return {
    element: h('section', { class: 'timeline', 'aria-label': 'Timeline' }, [
      header(zoom, hooks.comment),
      h('div', { class: 'tl-body' }, [drawLabels(), parts.scroll]),
    ]),
    render,
    setPlayhead: (ms) => {
      view.playheadMs = ms;
      placePlayhead(parts.playhead, view);
    },
    zoom: (factor) => {
      zoom(factor);
    },
  };
}

function placePlayhead(playhead: HTMLElement, view: ViewState): void {
  playhead.style.transform = `translateX(${String(msToPx(view.playheadMs, view.pxPerMs))}px)`;
}

function emptyView(): ViewState {
  return {
    pxPerMs: 0.1,
    durationMs: 0,
    items: [],
    edges: [],
    fitted: false,
    last: undefined,
    playheadMs: 0,
  };
}

/** Button and key zooms keep the playhead in view; wheel zooms anchor on the pointer instead. */
function keyAnchorPx(view: ViewState, scroll: HTMLElement): number {
  const { playheadMs, pxPerMs } = view;
  return zoomAnchorPx({
    playheadMs,
    pxPerMs,
    scrollLeft: scroll.scrollLeft,
    widthPx: scroll.clientWidth,
  });
}

function buildParts(): Parts {
  const canvas = h('div', { class: 'tl-canvas' });
  const cap = h('span', { class: 'tl-playhead-cap' });
  return {
    canvas,
    scroll: h('div', { class: 'tl-scroll' }, [canvas]),
    playhead: h('div', { class: 'tl-playhead', 'aria-hidden': 'true' }, [cap]),
  };
}

function header(zoom: (factor: number) => void, comment: () => void): HTMLElement {
  return h('div', { class: 'tl-head' }, [
    iconButton({
      icon: 'comment',
      label: 'Comment on the selection',
      shortcut: 'C',
      onClick: comment,
    }),
    iconButton({
      icon: 'zoomOut',
      label: 'Zoom out',
      shortcut: '-',
      onClick: () => {
        zoom(1 / 1.5);
      },
    }),
    iconButton({
      icon: 'zoomIn',
      label: 'Zoom in',
      shortcut: '=',
      onClick: () => {
        zoom(1.5);
      },
    }),
    h('span', { class: 'tl-hint', text: HINT }),
  ]);
}

/** Fits the clip once the timeline has a width (it is hidden until the first plan loads). */
function fit(
  view: ViewState,
  req: { state: StudioState; parts: Parts; retry: (s: StudioState) => void },
): void {
  const { analysis } = req.state;
  if (view.fitted || analysis === undefined) return;
  const width = req.parts.scroll.clientWidth;
  if (width === 0) {
    requestAnimationFrame(() => {
      // The newest state: one set while the pane had no width must not be drawn over.
      req.retry(view.last ?? req.state);
    });
    return;
  }
  view.pxPerMs = Math.max(
    fitPxPerMs(analysis.media.durationMs, width - 48),
    MIN_READABLE_PX_PER_MS,
  );
  view.fitted = true;
}

function dragContext(view: ViewState, req: { hooks: TimelineHooks; parts: Parts }): DragContext {
  return {
    pxPerMs: view.pxPerMs,
    durationMs: view.durationMs,
    edges: view.edges,
    commit: req.hooks.commit,
    click: (item, event) => {
      const node = req.parts.canvas.querySelector<HTMLElement>(
        `[data-key="${CSS.escape(item.key)}"]`,
      );
      if (node !== null) req.hooks.itemClick(item, event, node);
    },
  };
}

function drawInto(req: { state: StudioState; parts: Parts; view: ViewState }): void {
  const { state, view, parts } = req;
  const { plan, analysis } = state;
  if (plan === undefined || analysis === undefined) {
    parts.canvas.replaceChildren();
    return;
  }
  view.durationMs = analysis.media.durationMs;
  view.items = buildTrackItems({ plan, analysis, issues: state.issues });
  view.edges = wordEdges(analysis.transcript.words);
  const input: RowsInput = {
    items: view.items,
    durationMs: view.durationMs,
    pxPerMs: view.pxPerMs,
    selection: state.selection,
    selectedItem: state.selectedItem,
    cutRanges: plan.cuts.map((c) => c.range),
    unsure: misheardWords(state.issues),
  };
  parts.canvas.style.width = `${String(msToPx(view.durationMs, view.pxPerMs) + 40)}px`;
  const rows = drawRows(input);
  rows
    .find((r) => r.dataset['track'] === 'music')
    ?.append(...beatMarks(musicBeats(state), view.pxPerMs));
  parts.canvas.replaceChildren(
    drawRuler(view.durationMs, view.pxPerMs),
    ...rows,
    ...clipBoundaries(state, view.pxPerMs),
    parts.playhead,
  );
}

function musicBeats(state: StudioState): number[] {
  const timeline = timelineOf(state.plan, state.analysis);
  if (timeline === undefined || state.plan === undefined) return [];
  return sourceBeats({ plan: state.plan, timeline, tracks: state.assets?.musicTracks ?? [] });
}

/** A line where each joined clip starts (after the first), labelled with its file name. */
function clipBoundaries(state: StudioState, pxPerMs: number): HTMLElement[] {
  return state.segments.slice(1).map((segment, i) =>
    h(
      'div',
      {
        class: 'tl-boundary',
        style: `transform: translateX(${String(msToPx(segment.startMs, pxPerMs))}px)`,
        title: `Clip ${String(i + 2)}: ${segment.path.split(/[\\/]/).pop() ?? ''}`,
        'aria-hidden': 'true',
      },
      [h('span', { class: 'tl-boundary-label', text: `Clip ${String(i + 2)}` })],
    ),
  );
}

function wireCanvas(req: {
  parts: Parts;
  view: ViewState;
  hooks: TimelineHooks;
  zoom: (factor: number, anchorPx?: number) => void;
}): void {
  const { parts, view } = req;
  on(parts.canvas, 'pointerdown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-role="ruler"]') !== null) {
      scrub(event, { canvas: parts.canvas, view, seek: req.hooks.seek });
      return;
    }
    const node = target.closest<HTMLElement>('.tl-item');
    const item = view.items.find((i) => i.key === node?.dataset['key']);
    if (node !== null && item !== undefined) {
      startDrag(event, { node, item, ctx: dragContext(view, { hooks: req.hooks, parts }) });
    }
  });
  const onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const rect = parts.scroll.getBoundingClientRect();
    req.zoom(Math.exp(-event.deltaY * 0.01), event.clientX - rect.left);
  };
  parts.scroll.addEventListener('wheel', onWheel, { passive: false });
}

/** Ruler scrub: 1:1 with the pointer; past the ends the playhead rubber-bands, then springs back. */
function scrub(
  event: PointerEvent,
  req: { canvas: HTMLElement; view: ViewState; seek: (ms: number) => void },
): void {
  const { canvas, view } = req;
  const ruler = event.target as HTMLElement;
  ruler.setPointerCapture(event.pointerId);
  const playhead = canvas.querySelector<HTMLElement>('.tl-playhead');
  const endPx = msToPx(view.durationMs, view.pxPerMs);
  const at = (e: PointerEvent): void => {
    const x = e.clientX - canvas.getBoundingClientRect().left;
    const clamped = Math.min(endPx, Math.max(0, x));
    req.seek(pxToMs(clamped, view.pxPerMs));
    if (playhead !== null) playhead.style.translate = `${String(rubberBand(x - clamped, 60))}px 0`;
  };
  at(event);
  ruler.addEventListener('pointermove', at);
  const up = (): void => {
    ruler.removeEventListener('pointermove', at);
    if (playhead !== null) {
      void animate(
        playhead,
        { translate: '0px 0px' },
        { type: 'spring', bounce: 0.2, visualDuration: 0.35 },
      );
    }
  };
  ruler.addEventListener('pointerup', up, { once: true });
}
