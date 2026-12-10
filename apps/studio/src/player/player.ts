// The centre preview: the latest render (or the source clip before the first one), with
// play/pause, scrub, frame step and a time readout. Speaks SOURCE time to the rest of the app.
import type { TimelineSegment } from '@reelsmith/schema';
import { mediaUrl } from '../api.js';
import { h, on } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createFillPreview, type FillPreview } from './fill-preview.js';
import { buildControls } from './player-controls.js';
import { outputToSource, sourceToOutput } from './time-map.js';

export interface PlayerSource {
  readonly path: string;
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

export function createPlayer(): Player {
  const video = previewVideo();
  const fill = createFillPreview(video);
  const frame = playerFrame(fill);
  const state: PlayerState = { source: undefined, fps: 30, listeners: [] };
  const sourceMs = (): number => toSource(state, video.currentTime * 1000);
  const stepFrames = (count: number): void => {
    stepBy(video, count / state.fps);
  };
  const controls = buildControls({ video, stepFrames });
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
    toggle: () => {
      togglePlay(video);
    },
    stepFrames,
    setRate: (rate) => {
      setRate(video, rate);
    },
    onTime: (listener) => state.listeners.push(listener),
    setFps: (fps) => (state.fps = fps > 0 ? fps : 30),
  };
}

function playerFrame(fill: FillPreview): HTMLElement {
  const children = [fill.backdrop, fill.picture, emptyHint()];
  return h('div', { class: 'player-frame', 'data-aspect': '9:16' }, children);
}

/** A render already has the fill drawn in; only the raw clip needs the preview's. */
function rawClipUrl(source: PlayerSource | undefined): string | undefined {
  const raw = source !== undefined && source.segments === undefined && source.aspect === 'source';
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
  else video.src = mediaUrl(req.source.path);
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
