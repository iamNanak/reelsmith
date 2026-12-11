// Turns "these windows of this plan, please" into drafted bytes: one render_draft request at a
// time (draft-scheduler), a memory cache of drafted windows (draft-cache), and the reel's audio
// master fetched once per audio file. Which windows to ask for is the controller's choice.
import { errorText, mediaUrl, type api, type DraftReply } from '../api.js';
import { audioPrimingSec, windowStartSec } from '../player/mse-feed.js';
import { createDraftCache, type CachedDraft } from './draft-cache.js';
import { draftKey, windowRange } from './draft-grid.js';
import { createDraftScheduler, type DraftJob } from './draft-scheduler.js';

/** Quiet time after an edit before the draft is asked for. */
export const DEBOUNCE_MS = 800;
export const DRAFT_SCALE = 0.5;
export const DRAFT_STRIDE = 'auto';
const VIDEO_MIME = 'video/mp4; codecs="avc1.42E01E"';
const AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';
const UNAVAILABLE = 'DRAFT_UNAVAILABLE';
const INSTALL_HINT = 'Install the track in Music & SFX';
/** The plan names a track the library does not have: installing cannot help, picking can. */
const PICK_HINT = 'Pick another track in Music & SFX';
const KEEP_AUDIO = 2;

export interface PipelineAsk {
  readonly planId: string;
  readonly canvas: string;
  readonly options: object;
  readonly durationMs: number;
}

export interface DraftedWindow {
  readonly window: number;
  /** draftKey of the window: changes with the plan, canvas or options. */
  readonly key: string;
  readonly startSec: number;
  readonly bytes: ArrayBuffer;
  readonly mime: string;
}

export interface DraftedAudio {
  readonly bytes: ArrayBuffer;
  readonly mime: string;
  /** The audio file's path: a new key means a new master (an edit, a longer reel). */
  readonly key: string;
  readonly primingSec: number;
}

export interface PipelineDeps {
  draft: typeof api.draft;
  bytes(path: string, signal: AbortSignal): Promise<ArrayBuffer>;
  onWindow(w: DraftedWindow): void;
  onAudio(a: DraftedAudio): void;
  /** A window failed (after its retry); it is held back until the playhead or plan moves. */
  onFailed(error: string, window: number): void;
  onUnavailable(): void;
}

export interface DraftPipeline {
  /**
   * The windows wanted now, most urgent first; cached ones are delivered at once. Held-back
   * failures are forgotten when `playheadWindow` (default: the first window) or the plan
   * changes, and a held-back playhead window reports its failure again instead of going quiet.
   */
  ask(ask: PipelineAsk, windows: readonly number[], playheadWindow?: number): void;
  stop(): void;
  /** Forgets the held-back failed windows, so the next ask tries them again. */
  retry(): void;
}

/** A cache entry with what the Studio needs to play it again without asking. */
interface Drafted extends CachedDraft {
  readonly window: number;
  readonly mime: string;
  readonly audio?: { readonly path: string; readonly mime: string; readonly primingSec: number };
}

type Outcome =
  | { readonly kind: 'ready'; readonly win: Drafted; readonly audio?: DraftedAudio }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'unavailable' };

/** Fetches a file the bridge serves (a draft window or the audio master). */
export async function fetchBytes(path: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(mediaUrl(path), { signal });
  if (!res.ok) throw new Error(`Could not load the draft (${String(res.status)})`);
  return res.arrayBuffer();
}

function errorCode(reply: DraftReply): string | undefined {
  const code = (reply.error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** An engine answer that is not a window: no retry, it would answer the same. */
function refusal(reply: DraftReply): Outcome {
  const code = errorCode(reply);
  if (code === UNAVAILABLE) return { kind: 'unavailable' };
  if (code === 'ASSET_NOT_INSTALLED') return { kind: 'failed', error: INSTALL_HINT };
  if (code === 'MUSIC_TRACK_NOT_FOUND') return { kind: 'failed', error: PICK_HINT };
  return { kind: 'failed', error: errorText(reply) };
}

function drafted(req: { job: DraftJob; planId: string; reply: DraftReply; bytes: ArrayBuffer }) {
  const { job, reply } = req;
  const audio =
    reply.audioPath === undefined
      ? undefined
      : {
          path: reply.audioPath,
          mime: reply.audioMime ?? AUDIO_MIME,
          primingSec: audioPrimingSec(reply),
        };
  const win: Drafted = {
    key: job.key,
    planId: req.planId,
    window: job.window,
    startSec: windowStartSec(reply),
    bytes: req.bytes,
    mime: reply.mime ?? VIDEO_MIME,
    ...(audio === undefined ? {} : { audio }),
  };
  return win;
}

class Pipeline implements DraftPipeline {
  private readonly cache = createDraftCache();
  private readonly audios = new Map<string, DraftedAudio>();
  private readonly scheduler;
  private asks = new Map<string, PipelineAsk>();
  /** Held-back failed windows: key → error. */
  private readonly failed = new Map<string, string>();
  private focus = '';
  private sentAudio: string | undefined;
  private unavailable = false;

  constructor(private readonly deps: PipelineDeps) {
    this.scheduler = createDraftScheduler<Outcome>({
      fetch: (job, signal) => this.fetch(job, signal),
      onReady: (job, outcome) => {
        this.settle(job, outcome);
      },
      onFailed: (job, error) => {
        this.settle(job, { kind: 'failed', error: error.message });
      },
    });
  }

  ask(ask: PipelineAsk, windows: readonly number[], playheadWindow = windows[0] ?? -1): void {
    if (this.unavailable) return;
    const jobs = windows.map((window) => ({ key: windowKey(ask, window), window }));
    // A failed window waits until the playhead's window or the plan changes.
    const focus = windowKey(ask, playheadWindow);
    if (focus !== this.focus) this.failed.clear();
    this.focus = focus;
    this.asks = new Map(jobs.map((job) => [job.key, ask]));
    const wanted: DraftJob[] = [];
    for (const job of jobs) {
      const held = this.failed.get(job.key);
      if (held !== undefined) {
        if (job.window === playheadWindow) this.deps.onFailed(held, job.window);
        continue;
      }
      const ready = this.fromMemory(job.key);
      if (ready === undefined) wanted.push(job);
      else this.deliver(ready);
    }
    this.scheduler.want(wanted);
  }

  stop(): void {
    this.scheduler.stop();
  }

  retry(): void {
    this.failed.clear();
  }

  /** A cached window whose audio is in memory too, so it plays without a request. */
  private fromMemory(key: string) {
    const win = this.cache.get(key) as Drafted | undefined;
    if (win === undefined) return undefined;
    if (win.audio === undefined) return { win };
    const audio = this.audios.get(win.audio.path);
    return audio === undefined ? undefined : { win, audio };
  }

  private async fetch(job: DraftJob, signal: AbortSignal): Promise<Outcome> {
    const ask = this.asks.get(job.key);
    if (ask === undefined) throw new Error('The window is no longer wanted');
    const cached = this.cache.get(job.key) as Drafted | undefined;
    const got = cached === undefined ? await this.draftWindow({ job, ask, signal }) : cached;
    if (!('key' in got)) return got;
    if (got.audio === undefined) return { kind: 'ready', win: got };
    return { kind: 'ready', win: got, audio: await this.audioOf(got.audio, signal) };
  }

  private async draftWindow(req: { job: DraftJob; ask: PipelineAsk; signal: AbortSignal }) {
    const { job, ask, signal } = req;
    const range = windowRange(job.window, ask.durationMs);
    if (range === undefined) return { kind: 'failed', error: 'Past the end of the reel' } as const;
    const reply = await this.request({ ask, range, signal });
    if (reply === undefined) return { kind: 'unavailable' } as const;
    if (!reply.ok || reply.videoPath === undefined) return refusal(reply);
    const bytes = await this.deps.bytes(reply.videoPath, signal);
    const win = drafted({ job, planId: ask.planId, reply, bytes });
    this.cache.put(win);
    return win;
  }

  /** undefined: the bridge has no render_draft (an older engine answers 501). */
  private async request(req: {
    ask: PipelineAsk;
    range: { startMs: number; endMs: number };
    signal: AbortSignal;
  }): Promise<DraftReply | undefined> {
    const { ask, range } = req;
    const body = {
      planId: ask.planId,
      ...range,
      canvas: ask.canvas,
      scale: DRAFT_SCALE,
      stride: DRAFT_STRIDE,
      audio: true,
      options: ask.options,
    } as const;
    try {
      return await this.deps.draft(body, req.signal);
    } catch (error) {
      if (error instanceof Error && error.message === UNAVAILABLE) return undefined;
      throw error;
    }
  }

  private async audioOf(ref: NonNullable<Drafted['audio']>, signal: AbortSignal) {
    const known = this.audios.get(ref.path);
    if (known !== undefined) return known;
    const bytes = await this.deps.bytes(ref.path, signal);
    const audio: DraftedAudio = {
      bytes,
      mime: ref.mime,
      key: ref.path,
      primingSec: ref.primingSec,
    };
    this.audios.set(ref.path, audio);
    for (const old of [...this.audios.keys()].slice(0, -KEEP_AUDIO)) this.audios.delete(old);
    return audio;
  }

  private settle(job: DraftJob, outcome: Outcome): void {
    if (outcome.kind === 'ready') {
      this.deliver(outcome);
      return;
    }
    if (outcome.kind === 'unavailable') {
      this.unavailable = true;
      this.scheduler.stop();
      this.deps.onUnavailable();
      return;
    }
    this.failed.set(job.key, outcome.error);
    this.deps.onFailed(outcome.error, job.window);
  }

  /** The audio master first (only when it is a new one), then the window. */
  private deliver(ready: { win: Drafted; audio?: DraftedAudio | undefined }): void {
    const { win, audio } = ready;
    if (audio !== undefined && audio.key !== this.sentAudio) {
      this.sentAudio = audio.key;
      this.deps.onAudio(audio);
    }
    const { window, key, startSec, bytes, mime } = win;
    this.deps.onWindow({ window, key, startSec, bytes, mime });
  }
}

/** The cache key of one window of this ask (the stride and scale the pipeline drafts at). */
export function windowKey(ask: PipelineAsk, window: number): string {
  const { planId, canvas, options } = ask;
  return draftKey({ planId, canvas, options, window, stride: DRAFT_STRIDE, scale: DRAFT_SCALE });
}

export function createDraftPipeline(deps: PipelineDeps): DraftPipeline {
  return new Pipeline(deps);
}
