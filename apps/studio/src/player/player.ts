// The centre preview: the latest render (or the source clip before the first one), with
// play/pause, scrub, frame step and a time readout. Speaks SOURCE time to the rest of the app.
import type { TimelineSegment } from '@reelsmith/schema';
import { mediaUrl } from '../api.js';
import { h, on } from '../ui/dom.js';
import { icon, textButton } from '../ui/icons.js';
import { keepFocus, type Focusable } from './badge-focus.js';
import { createFillPreview, type FillPreview } from './fill-preview.js';
import { buildControls } from './player-controls.js';
import { outputToSource, sourceToOutput } from './time-map.js';

/** Exactly one of `path` (a file the bridge serves) or `url` (e.g. a draft MediaSource). */
export interface PlayerSource {
  readonly path?: string;
  readonly url?: string;
  /** Segments of the plan the file was rendered from; undefined: the file IS the source. */
  readonly segments?: readonly TimelineSegment[];
  readonly aspect: string;
}

export interface Player {
  readonly element: HTMLElement;
  readonly frame: HTMLElement;
  readonly video: HTMLVideoElement;
  setSource(source: PlayerSource | undefined, autoplay?: boolean): void;
  sourceMs(): number;
  seekSource(ms: number): void;
  toggle(): void;
  stepFrames(count: number): void;
  setRate(rate: number): void;
  onTime(listener: (sourceMs: number) => void): void;
  setFps(fps: number): void;
  /** A small status pill over the picture ("Drafting…"); undefined hides it. */
  setBadge(text: string | undefined): void;
  /** A button in the badge (the draft's Retry); undefined removes it. */
  setBadgeAction(action: BadgeAction | undefined): void;
  /** The video started seeking (scrub, step, timeline click). */
  onSeeking(listener: () => void): void;
  /** Playback stalled for lack of data. */
  onWaiting(listener: () => void): void;
}

export interface BadgeAction {
  readonly label: string;
  run(): void;
}

interface PlayerState {
  source: PlayerSource | undefined;
  fps: number;
  readonly listeners: ((ms: number) => void)[];
}

function togglePlay(video: HTMLVideoElement): void {
  if (video.paused) void video.play().catch(() => undefined);
  else video.pause();
}

export function createPlayer(opts: { controlsExtra?: HTMLElement } = {}): Player {
  const video = previewVideo();
  const fill = createFillPreview(video);
  const state: PlayerState = { source: undefined, fps: 30, listeners: [] };
  const sourceMs = (): number => toSource(state, video.currentTime * 1000);
  const stepFrames = (count: number): void => {
    stepBy(video, count / state.fps);
  };
  const controls = buildControls({ video, stepFrames, extra: opts.controlsExtra });
  const badge = playerBadge(() => controls.play);
  const frame = playerFrame(fill, badge.element);
  watchTime(video, () => {
    fill.draw();
    const ms = sourceMs();
    for (const listener of state.listeners) listener(ms);
    controls.update();
  });
  return {
    element: h('div', { class: 'player' }, [frame, controls.element]),
    frame,
    video,
    setSource: (source, autoplay = false) => {
      setSource({ video, frame, state }, { source, autoplay });
      fill.show(rawClipUrl(source));
    },
    sourceMs,
    seekSource: (ms) => {
      seekSource(video, state, ms);
    },
    stepFrames,
    setRate: (rate) => {
      setRate(video, rate);
    },
    onTime: (listener) => state.listeners.push(listener),
    setFps: (fps) => (state.fps = fps > 0 ? fps : 30),
    ...videoEvents(video),
    setBadge: badge.set,
    setBadgeAction: badge.setAction,
  };
}

function videoEvents(video: HTMLVideoElement): Pick<Player, 'toggle' | 'onSeeking' | 'onWaiting'> {
  return {
    toggle: () => {
      togglePlay(video);
    },
    onSeeking: (listener) => on(video, 'seeking', listener),
    onWaiting: (listener) => on(video, 'waiting', listener),
  };
}

function playerBadge(fallback: () => Focusable | undefined) {
  let action: BadgeAction | undefined;
  const label = h('span', { class: 'player-badge-text' });
  const button = textButton('', () => action?.run(), 'player-badge-action');
  button.hidden = true;
  const element = h('div', { class: 'player-badge', hidden: true, 'aria-live': 'polite' }, [
    label,
    button,
  ]);
  // Retry hides itself once pressed: focus moves to the play button instead of <body>.
  const change = (apply: () => void): void => {
    const wasActive = document.activeElement === button;
    apply();
    keepFocus({ wasActive, stillShown: !button.hidden && !element.hidden, fallback: fallback() });
  };
  const set = (text: string | undefined): void => {
    change(() => {
      label.textContent = text ?? '';
      element.hidden = text === undefined || text === '';
    });
  };
  const setAction = (next: BadgeAction | undefined): void => {
    change(() => {
      action = next;
      button.textContent = next?.label ?? '';
      button.hidden = next === undefined;
    });
  };
  return { element, set, setAction };
}

function playerFrame(fill: FillPreview, badge: HTMLElement): HTMLElement {
  const children = [fill.backdrop, fill.picture, emptyHint(), badge];
  return h('div', { class: 'player-frame', 'data-aspect': '9:16' }, children);
}

/** A render already has the fill drawn in; only the raw clip needs the preview's. */
function rawClipUrl(source: PlayerSource | undefined): string | undefined {
  if (source?.path === undefined) return undefined;
  const raw = source.segments === undefined && source.aspect === 'source';
  return raw ? mediaUrl(source.path) : undefined;
}

function previewVideo(): HTMLVideoElement {
  return h('video', {
    class: 'player-video',
    playsinline: true,
    preload: 'auto',
    'aria-label': 'Preview',
  });
}

function stepBy(video: HTMLVideoElement, seconds: number): void {
  video.pause();
  video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
}

function seekSource(video: HTMLVideoElement, state: PlayerState, ms: number): void {
  const segments = state.source?.segments;
  const out = segments === undefined ? ms : sourceToOutput(segments, ms);
  video.currentTime = Math.max(0, out / 1000);
}

function toSource(state: PlayerState, outMs: number): number {
  const segments = state.source?.segments;
  return segments === undefined ? outMs : outputToSource(segments, outMs);
}

/** Calls `tick` every frame while playing, and after seeks and pauses. */
function watchTime(video: HTMLVideoElement, tick: () => void): void {
  const loop = (): void => {
    tick();
    if (!video.paused) requestAnimationFrame(loop);
  };
  on(video, 'play', () => requestAnimationFrame(loop));
  for (const type of ['seeked', 'loadedmetadata', 'pause', 'durationchange'] as const)
    on(video, type, tick);
}

function setSource(
  els: { video: HTMLVideoElement; frame: HTMLElement; state: PlayerState },
  req: { source: PlayerSource | undefined; autoplay: boolean },
): void {
  const { video, frame, state } = els;
  state.source = req.source;
  frame.dataset['aspect'] = req.source?.aspect ?? '9:16';
  frame.classList.toggle('has-video', req.source !== undefined);
  if (req.source === undefined) video.removeAttribute('src');
  else {
    // Safari only opens a ManagedMediaSource on a video that cannot be sent to AirPlay.
    video.disableRemotePlayback = req.source.url !== undefined;
    video.src = req.source.url ?? mediaUrl(req.source.path ?? '');
  }
  if (req.autoplay) void video.play().catch(() => undefined);
}

function setRate(video: HTMLVideoElement, rate: number): void {
  if (rate === 0) {
    video.pause();
    return;
  }
  // Browsers cannot play backwards; J steps back a frame-burst instead.
  if (rate < 0) {
    video.pause();
    video.currentTime = Math.max(0, video.currentTime + rate * 0.5);
    return;
  }
  video.playbackRate = rate;
  void video.play().catch(() => undefined);
}

function emptyHint(): HTMLElement {
  return h('div', { class: 'player-empty' }, [
    icon('render', 28),
    h('p', { text: 'Render to see the reel here' }),
  ]);
}
