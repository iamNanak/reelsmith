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
import { realReply } from './draft-replies.fakes.js';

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

function fakePlayer() {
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

/** Window bytes → how long the window plays (frameCount / fps of its reply), like the real file. */
const lengths = new WeakMap<ArrayBuffer, number>();

/** Adds [start, end] the way a SourceBuffer does: ranges closer than 1 ms join into one. */
function addRange(ranges: Ranges, start: number, end: number): void {
  let [a, b] = [start, end];
  const rest = ranges.filter(([x, y]) => {
    if (y < a - 0.001 || x > b + 0.001) return true;
    [a, b] = [Math.min(a, x), Math.max(b, y)];
    return false;
  });
  ranges.splice(
    0,
    ranges.length,
    ...[...rest, [a, b] as [number, number]].sort((p, q) => p[0] - q[0]),
  );
}

/** Removes [start, end) the way a SourceBuffer does: ranges are trimmed or split, not dropped whole. */
function removeFrom(ranges: Ranges, start: number, end: number): void {
  const kept: Ranges = [];
  for (const [a, b] of ranges) {
    if (b <= start || a >= end) kept.push([a, b]);
    else {
      if (a < start) kept.push([a, start]);
      if (b > end) kept.push([end, b]);
    }
  }
  ranges.splice(0, ranges.length, ...kept);
}

/** The opened media around the fake feed: duration changes go in the log, ends beside it. */
function openedDraft(req: { feed: object; log: string[]; ends: number[] }) {
  const { feed, log, ends } = req;
  const setDurationSec = (sec: number) => {
    log.push(`duration ${sec.toFixed(2)}`);
    return Promise.resolve();
  };
  // Where in the log each endOfStream came (kept out of the log: other tests match it whole).
  const endOfStream = () => {
    ends.push(log.length);
    return Promise.resolve();
  };
  return { feed, setDurationSec, endOfStream };
}

function fakeMedia(ranges: Ranges = [], durationSec = 6.95) {
  const log: string[] = [];
  const closed: string[] = [];
  const ensured: number[] = [];
  const ends: number[] = [];
  const feed = {
    appendAudio: vi.fn((m: { primingSec?: number }) => {
      log.push(`audio ${String(m.primingSec)}`);
      return Promise.resolve();
    }),
    appendWindow: vi.fn((w: { startSec: number; bytes: ArrayBuffer }) => {
      log.push(`window ${String(w.startSec)}`);
      const length = lengths.get(w.bytes) ?? 6;
      addRange(ranges, w.startSec, Math.min(w.startSec + length, durationSec));
      return Promise.resolve();
    }),
    videoSpans: (start: number, end: number) => ranges.some(([a, b]) => a <= start && b >= end),
    removeRange: vi.fn((start: number, end: number) => {
      log.push(`remove ${String(start)}-${String(end)}`);
      removeFrom(ranges, start, end);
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
    const opened = Promise.resolve(openedDraft({ feed, log, ends }) as never);
    return { url, opened, close: () => closed.push(url) };
  });
  return { create, feed, log, closed, ensured, ends };
}

/** The real engine's reply (29.97 fps reel, stride 2); the plan's files named by window. */
export function reply(a: DraftAsk): DraftReply {
  return realReply(a);
}

function fakePage(hidden = false) {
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

/** render_draft and the file fetch: each served window plays for its reply's frameCount / fps. */
function served(answer: DraftFn = (a) => Promise.resolve(reply(a))) {
  const spans = new Map<string, number>();
  const draft = vi.fn(async (a: DraftAsk, signal?: AbortSignal) => {
    const got = await answer(a, signal);
    const { videoPath, frameCount, fps } = got;
    if (videoPath !== undefined && frameCount !== undefined && fps !== undefined && fps > 0)
      spans.set(videoPath, frameCount / fps);
    return got;
  });
  const bytes = vi.fn((path: string) => {
    const file = new ArrayBuffer(8);
    const span = spans.get(path);
    if (span !== undefined) lengths.set(file, span);
    return Promise.resolve(file);
  });
  return { draft, bytes };
}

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
  const { draft, bytes } = served(req.draft);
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
