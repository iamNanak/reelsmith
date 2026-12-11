import {
  buildTimeline,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { audioKeyText, draftName, videoKeyText } from '../domain/draft-key.js';
import { audioMetaOf, videoMetaOf, type AudioMeta, type DraftMeta } from '../domain/draft-meta.js';
import { draftsToPrune, staleDrafts } from '../domain/draft-prune.js';
import { activeLook, checkLook, type RenderLook } from '../domain/render-look.js';
import {
  applyRenderOptions,
  type RenderOptions,
  type VoiceRequest,
} from '../domain/render-options.js';
import type { Clock } from '../ports/clock.port.js';
import type { DraftRenderer, DraftScale, DraftStride } from '../ports/draft-renderer.port.js';
import type { DraftStore } from '../ports/draft-store.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';
import { loadPlanAndAnalysis } from './render-reel.js';
import { SharedRun } from './shared-run.js';

export interface DraftRequest {
  readonly planId: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly canvas?: Canvas;
  readonly scale: DraftScale;
  readonly stride: DraftStride;
  readonly options: RenderOptions;
  readonly look: RenderLook;
  /** Also answer with the reel's audio master (built in parallel with the window). */
  readonly audio: boolean;
}

export interface DraftAnswer extends DraftMeta {
  readonly videoPath: string;
  readonly audioPath?: string;
  readonly audioMime?: string;
  /** The audio master's AAC priming: the player sets `timestampOffset = -audioPrimingSec`. */
  readonly audioPrimingSec?: number;
  /** The window came from the cache (the audio may still have been built). */
  readonly cached: boolean;
}

export interface DraftDeps {
  readonly renderer: DraftRenderer;
  readonly store: DraftStore;
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly clock: Clock;
  readonly logger: Logger;
  /** DRAFT_FORMAT plus the MCP build's file time: an engine change never serves old drafts. */
  readonly engine: string;
}

/** One draft call, worked out: the plan as render draws it, and the two file names. */
interface Prepared {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly canvas: Canvas;
  readonly look: RenderLook;
  readonly voice?: VoiceRequest;
  readonly video: string;
  readonly audio: string;
}

type Audio = { readonly path: string } & AudioMeta;

/** `run` when it is still making the file `name` (so a caller joins it). */
function live<T>(run: SharedRun<T> | undefined, name: string): SharedRun<T> | undefined {
  return run !== undefined && run.name === name && !run.finished ? run : undefined;
}

/**
 * Draft windows for the Studio preview, cached on disk by what their pixels depend on. One
 * window is drawn at a time: a request for another window replaces the running one (latest
 * wins), the same window joins it. The audio master is built at most once per audio key, in
 * parallel with the window, and a new window never stops it; a caller who wants the window
 * without waiting for the audio asks with `audio: false` (the same window joins). Drafts are
 * not job-queue work and take no engine lock: they are short and the Studio pauses them during
 * a render.
 */
export class DraftService {
  private videoRun: SharedRun<DraftMeta> | undefined;
  private audioRun: SharedRun<AudioMeta> | undefined;

  constructor(private readonly deps: DraftDeps) {}

  /** Removes drafts older than a day and `.part` files a stopped server left behind. */
  async start(): Promise<void> {
    const { store, clock } = this.deps;
    const stale = staleDrafts(await store.list(), clock.now());
    await Promise.all(stale.map((name) => store.remove(name)));
  }

  async draft(req: DraftRequest, signal?: AbortSignal): Promise<Result<DraftAnswer, EngineError>> {
    const prepared = await this.prepare(req);
    if (!prepared.ok) return prepared;
    const call = new AbortController();
    const stop = (): void => {
      call.abort();
    };
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted === true) call.abort();
    try {
      return await this.both(req, prepared.value, call.signal);
    } finally {
      signal?.removeEventListener('abort', stop);
      call.abort(); // Leaves every run this call still waits on.
    }
  }

  /** The audio is joined first, so a window that replaces another never leaves it unwaited. */
  private async both(
    req: DraftRequest,
    p: Prepared,
    signal: AbortSignal,
  ): Promise<Result<DraftAnswer, EngineError>> {
    const audio = req.audio ? this.audioOf(p, signal) : undefined;
    const video = await this.videoOf(req, p, signal);
    if (!video.ok) return video;
    const sound = audio === undefined ? undefined : await audio;
    if (sound?.ok === false) return sound;
    const master = sound?.value;
    return ok({
      ...video.value,
      ...(master === undefined
        ? {}
        : { audioPath: master.path, audioMime: master.mime, audioPrimingSec: master.primingSec }),
    });
  }

  private async prepare(req: DraftRequest): Promise<Result<Prepared, EngineError>> {
    const look = checkLook(req.look);
    if (!look.ok) return look;
    const loaded = await loadPlanAndAnalysis(this.deps, req.planId);
    if (!loaded.ok) return loaded;
    const { plan } = loaded.value;
    const { analysis } = loaded.value.stored;
    const applied = applyRenderOptions({ plan, analysis, options: req.options });
    const canvas = req.canvas ?? plan.canvases[0] ?? '9:16';
    const active = activeLook(look.value);
    const { engine } = this.deps;
    const clipSha = analysis.media.sha256;
    const { options, startMs, endMs, stride, scale } = req;
    const window = { options, startMs, endMs, stride, scale };
    const videoKey = videoKeyText({ ...window, plan, canvas, look: active, engine, clipSha });
    const audioKey = audioKeyText({
      segments: buildTimeline(plan, analysis).segments,
      audio: plan.audio,
      broll: plan.broll,
      styleId: plan.style.id,
      voice: applied.voice,
      engine,
      clipSha,
    });
    const { hasher } = this.deps;
    return ok({
      plan: applied.plan,
      analysis,
      canvas,
      look: active,
      ...(applied.voice === undefined ? {} : { voice: applied.voice }),
      video: draftName.video(hasher.sha256Hex(videoKey)),
      audio: draftName.audio(hasher.sha256Hex(audioKey)),
    });
  }

  private async videoOf(
    req: DraftRequest,
    p: Prepared,
    signal: AbortSignal,
  ): Promise<Result<DraftAnswer, EngineError>> {
    const { store } = this.deps;
    const videoPath = store.pathOf(p.video);
    if (live(this.videoRun, p.video) === undefined) {
      const cached = videoMetaOf(await this.cached(p.video));
      if (cached !== undefined) {
        await store.touch(p.video);
        return ok({ ...cached, videoPath, cached: true });
      }
    }
    const run = live(this.videoRun, p.video) ?? this.replaceVideo(req, p);
    const drawn = await run.join(signal);
    return drawn.ok ? ok({ ...drawn.value, videoPath, cached: false }) : drawn;
  }

  /** Latest wins: the running window stops and this one starts. */
  private replaceVideo(req: DraftRequest, p: Prepared): SharedRun<DraftMeta> {
    this.videoRun?.supersede();
    this.videoRun = this.newVideoRun(req, p);
    return this.videoRun;
  }

  private newVideoRun(req: DraftRequest, p: Prepared): SharedRun<DraftMeta> {
    const { renderer, store } = this.deps;
    const { startMs, endMs, stride, scale } = req;
    const window = { plan: p.plan, analysis: p.analysis, canvas: p.canvas, look: p.look };
    return new SharedRun(p.video, p.video, async (signal) => {
      await store.ready();
      const outPath = store.pathOf(p.video);
      const drawn = await renderer.video({
        ...window,
        startMs,
        endMs,
        stride,
        scale,
        outPath,
        signal,
      });
      if (drawn.ok) await this.saved(p.video, drawn.value);
      return drawn;
    });
  }

  /** The audio master: cached, joined, or built (a new audio key replaces the old build). */
  private async audioOf(p: Prepared, signal: AbortSignal): Promise<Result<Audio, EngineError>> {
    const path = this.deps.store.pathOf(p.audio);
    if (live(this.audioRun, p.audio) === undefined) {
      const cached = audioMetaOf(await this.cached(p.audio));
      if (cached !== undefined) {
        await this.deps.store.touch(p.audio);
        return ok({ ...cached, path });
      }
    }
    const run = live(this.audioRun, p.audio) ?? this.replaceAudio(p);
    const built = await run.join(signal);
    return built.ok ? ok({ ...built.value, path }) : built;
  }

  /** A new audio key stops the old build (only another audio key does). */
  private replaceAudio(p: Prepared): SharedRun<AudioMeta> {
    this.audioRun?.supersede();
    this.audioRun = this.newAudioRun(p);
    return this.audioRun;
  }

  private newAudioRun(p: Prepared): SharedRun<AudioMeta> {
    const { renderer, store } = this.deps;
    const voice = p.voice === undefined ? {} : { voice: p.voice };
    return new SharedRun(p.audio, p.audio, async (signal) => {
      await store.ready();
      const outPath = store.pathOf(p.audio);
      const built = await renderer.audio({
        plan: p.plan,
        analysis: p.analysis,
        ...voice,
        outPath,
        signal,
      });
      if (built.ok) await this.saved(p.audio, built.value);
      return built;
    });
  }

  /** The saved meta of a finished draft file, or undefined when there is none. */
  private async cached(name: string): Promise<unknown> {
    const { store } = this.deps;
    return (await store.exists(name)) ? store.readMeta(name) : undefined;
  }

  /** Saves a finished draft's meta, then prunes the cache, keeping every file in use. */
  private async saved(name: string, meta: DraftMeta | AudioMeta): Promise<void> {
    const { store, logger } = this.deps;
    await store.writeMeta(name, meta);
    const inUse = [name, this.videoRun?.name, this.audioRun?.name].filter(
      (used): used is string => used !== undefined,
    );
    const keep = new Set(inUse.flatMap((used) => [used, `${used}.json`]));
    try {
      const prune = draftsToPrune(await store.list(), keep);
      await Promise.all(prune.map((gone) => store.remove(gone)));
    } catch (cause) {
      logger.warn('draft cache prune failed', { reason: String(cause) });
    }
  }
}
