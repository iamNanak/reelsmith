// Fakes for the draft controller tests: a player, a MediaSource factory, render_draft, a page.
import { AnalysisSchema, parseEditPlan, type Analysis, type EditPlan } from '@reelsmith/schema';
import { vi } from 'vitest';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import planJson from '../../../../docs/examples/billboard-plan.json';
import type { DraftAsk, DraftReply } from '../api.js';
import type { DraftMedia, DraftMediaRequest } from '../player/draft-media.js';
import type { Player, PlayerSource } from '../player/player.js';
import { createStore, initialState, type StudioState } from '../store.js';
import { startDraftController, type PageVisibility } from './draft-controller.js';

export const analysis: Analysis = AnalysisSchema.parse(analysisJson);
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan does not parse');
/** Cuts 2.9–3.45 s and 5.15–6.65 s of a 9 s clip: the reel is 6.95 s, windows 0 and 1. */
export const plan: EditPlan = parsed.value;

/** The VIDEO SourceBuffer's ranges, as [start, end] seconds; the fake feed adds and removes them. */
export type Ranges = [number, number][];

function timeRanges(ranges: Ranges): TimeRanges {
  return {
    length: ranges.length,
    start: (i: number) => ranges[i]?.[0] ?? 0,
    end: (i: number) => ranges[i]?.[1] ?? 0,
  };
}

function fakeVideo() {
  const video = Object.assign(new EventTarget(), {
    currentTime: 1,
    paused: true,
    playbackRate: 1,
    play: vi.fn(() => {
      video.paused = false;
      video.dispatchEvent(new Event('play'));
      return Promise.resolve();
    }),
    pause: vi.fn(() => {
      video.paused = true;
      video.dispatchEvent(new Event('pause'));
    }),
  });
  // The element's buffered is audio ∩ video; here the audio is missing, so it is always empty:
  // the controller must judge windows by the video SourceBuffer (feed.videoSpans).
  Object.defineProperty(video, 'buffered', { get: () => timeRanges([]) });
  return video;
}

export function fakePlayer() {
  const at = { sourceMs: 1000 };
  const actions: ({ label: string; run(): void } | undefined)[] = [];
  const sources: { source: PlayerSource | undefined; autoplay: boolean }[] = [];
  const seeks: number[] = [];
  const ticks: ((ms: number) => void)[] = [];
  const video = fakeVideo();
  const on = (type: string) => (listener: () => void) => {
    video.addEventListener(type, listener);
  };
  const player = {
    video,
    setSource: (source: PlayerSource | undefined, autoplay = false) => {
      sources.push({ source, autoplay });
    },
    sourceMs: () => at.sourceMs,
    seekSource: (ms: number) => seeks.push(ms),
    onSeeking: on('seeking'),
    onWaiting: on('waiting'),
    onTime: (listener: (ms: number) => void) => ticks.push(listener),
    setBadgeAction: (action: { label: string; run(): void } | undefined) => actions.push(action),
  } as unknown as Player;
  const tick = () => {
    for (const listener of ticks) listener(at.sourceMs);
  };
  const fire = (type: string) => video.dispatchEvent(new Event(type));
  return { player, video, at, sources, seeks, tick, fire, actions };
}

export function fakeMedia(ranges: Ranges = [], durationSec = 6.95) {
  const log: string[] = [];
  const closed: string[] = [];
  const ensured: number[] = [];
  const feed = {
    appendAudio: vi.fn((m: { primingSec?: number }) => {
      log.push(`audio ${String(m.primingSec)}`);
      return Promise.resolve();
    }),
    appendWindow: vi.fn((w: { startSec: number }) => {
      log.push(`window ${String(w.startSec)}`);
      ranges.push([w.startSec, Math.min(w.startSec + 6, durationSec)]);
      return Promise.resolve();
    }),
    videoSpans: (start: number, end: number) => ranges.some(([a, b]) => a <= start && b >= end),
    removeRange: vi.fn((start: number, end: number) => {
      log.push(`remove ${String(start)}-${String(end)}`);
      const kept = ranges.filter(([a]) => a < start || a >= end);
      ranges.splice(0, ranges.length, ...kept);
      return Promise.resolve();
    }),
    ensureAudio: vi.fn((sec: number) => {
      ensured.push(sec);
      return Promise.resolve(false);
    }),
  };
  let made = 0;
  const create = vi.fn((req: DraftMediaRequest): DraftMedia | undefined => {
    const url = `blob:draft-${String(made++)}`;
    log.push(`media ${req.durationSec.toFixed(2)}`);
    const setDurationSec = (sec: number) => {
      log.push(`duration ${sec.toFixed(2)}`);
      return Promise.resolve();
    };
    const opened = Promise.resolve({ feed, setDurationSec } as never);
    return { url, opened, close: () => closed.push(url) };
  });
  return { create, feed, log, closed, ensured };
}

export function reply(a: DraftAsk): DraftReply {
  return {
    ok: true,
    videoPath: `/w/${a.planId}-${String(a.startMs)}.mp4`,
    audioPath: `/w/${a.planId}-audio.m4a`,
    audioMime: 'audio/mp4; codecs="mp4a.40.2"',
    audioPrimingSec: 0.02,
    firstFrame: (a.startMs * 30) / 1000,
    fps: 30,
    startMs: a.startMs,
    endMs: a.endMs,
    mime: 'video/mp4; codecs="avc1.42E01E"',
  };
}

export function fakePage(hidden = false) {
  const listeners: (() => void)[] = [];
  const state = { hidden };
  const page: PageVisibility = {
    hidden: () => state.hidden,
    onChange: (listener) => {
      listeners.push(listener);
      return () => undefined;
    },
  };
  const set = (next: boolean) => {
    state.hidden = next;
    for (const listener of listeners) listener();
  };
  return { page, set };
}

type DraftFn = (a: DraftAsk, signal?: AbortSignal) => Promise<DraftReply>;

export function setup(
  req: {
    patch?: Partial<StudioState>;
    draft?: DraftFn;
    noMse?: boolean;
    durationSec?: number;
  } = {},
) {
  const store = createStore({
    ...initialState,
    phase: 'ready',
    analysis,
    planId: 'p1',
    plan,
    previewMode: 'draft',
    ...req.patch,
  });
  const ranges: Ranges = [];
  const fake = fakePlayer();
  const media = fakeMedia(ranges, req.durationSec);
  const page = fakePage();
  const draft = vi.fn(req.draft ?? ((a: DraftAsk) => Promise.resolve(reply(a))));
  const bytes = vi.fn(() => Promise.resolve(new ArrayBuffer(8)));
  const createMedia = req.noMse === true ? () => undefined : media.create;
  const controller = startDraftController({
    store,
    player: fake.player,
    options: { draft, bytes, createMedia, page: page.page },
  });
  return { store, ...fake, media, page, draft, controller, ranges };
}

/** Lets the fake promises (draft, bytes, opened, appends) settle; moves fake time by 1 ms. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await vi.advanceTimersByTimeAsync(0);
}

export const asked = (draft: { mock: { calls: [DraftAsk, ...unknown[]][] } }) =>
  draft.mock.calls.map(([a]) => `${a.planId}@${String(a.startMs)}`);
