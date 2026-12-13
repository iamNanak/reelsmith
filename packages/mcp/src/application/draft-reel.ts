import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { audioMetaOf, videoMetaOf, type AudioMeta, type DraftMeta } from '../domain/draft-meta.js';
import { draftsToPrune, staleDrafts } from '../domain/draft-prune.js';
import { stackOf } from '../domain/error-stack.js';
import type { Clock } from '../ports/clock.port.js';
import type { DraftRenderer } from '../ports/draft-renderer.port.js';
import type { DraftStore } from '../ports/draft-store.port.js';
import type { Logger } from '../ports/logger.port.js';
import {
  prepareDraft,
  type DraftRequest,
  type PrepareDeps,
  type Prepared,
} from './draft-prepare.js';
import { DRAFT_CANCELLED, DRAFT_STOPPED, SharedRun } from './shared-run.js';

export type { DraftRequest } from './draft-prepare.js';

export interface DraftAnswer extends DraftMeta {
  readonly videoPath: string;
  readonly audioPath?: string;
  readonly audioMime?: string;
  /** The audio master's AAC priming: the player sets `timestampOffset = -audioPrimingSec`. */
  readonly audioPrimingSec?: number;
  /** Why the audio master is missing when the window itself was drawn. */
  readonly audioError?: EngineError;
  /** The window came from the cache (the audio may still have been built). */
  readonly cached: boolean;
}

export interface DraftDeps extends PrepareDeps {
  readonly renderer: DraftRenderer;
  readonly store: DraftStore;
  readonly clock: Clock;
  readonly logger: Logger;
}

type Audio = { readonly path: string } & AudioMeta;

const DRAFT_CRASHED = engineError(
  'INTERNAL',
  'The draft failed unexpectedly.',
  'This is a bug; the server log has details.',
);

/** `run` when it is still making the file `name` (so a caller joins it). */
function live<T>(run: SharedRun<T> | undefined, name: string): SharedRun<T> | undefined {
  return run !== undefined && run.name === name && !run.finished ? run : undefined;
}

/** `work`'s result, or undefined as soon as `signal` aborts (the work itself goes on). */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const stop = (): void => {
      resolve(undefined);
    };
    signal.addEventListener('abort', stop, { once: true });
    void work.then((value) => {
      signal.removeEventListener('abort', stop);
      resolve(value);
    });
  });
}

const cancelled = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

function audioFields(sound: Result<Audio, EngineError>): Partial<DraftAnswer> {
  if (!sound.ok) return { audioError: sound.error };
  const { path, mime, primingSec } = sound.value;
  return { audioPath: path, audioMime: mime, audioPrimingSec: primingSec };
}

/**
 * Draft windows for the Studio preview, cached on disk by what their pixels depend on. One
 * window is drawn at a time: a request for another window replaces the running one (latest
 * wins), the same window joins it. The audio master is built at most once per audio key, in
 * parallel with the window and independent of it: a new window never stops it, a caller whose
 * window was replaced keeps waiting on it (so it finishes into the cache), and only a new audio
 * key replaces it. A caller who wants the window without waiting for the audio asks with
 * `audio: false` (the same window joins). Drafts are not job-queue work and take no engine
 * lock: they are short and the Studio pauses them during a render. The first draft runs
 * `start()` (once) before anything else.
 */
export class DraftService {
  private videoRun: SharedRun<DraftMeta> | undefined;
  private audioRun: SharedRun<AudioMeta> | undefined;
  /** Each run writes `<name>.<runId>` (and its `.part`), so no run touches another's files. */
  private readonly writing = new Set<string>();
  private runs = 0;
  private starting: Promise<void> | undefined;
  /** The service's lifetime: the audio master joins with it, and stop() fires it. */
  private readonly life = new AbortController();

  constructor(private readonly deps: DraftDeps) {}

  /**
   * Removes drafts older than a day and `.part` files a stopped server left behind. Runs once
   * (later calls share it), and the first draft awaits it, so it never sweeps a live part.
   */
  start(): Promise<void> {
    this.starting ??= this.sweep();
    return this.starting;
  }

  private async sweep(): Promise<void> {
    const { store, clock } = this.deps;
    const stale = staleDrafts(await store.list(), clock.now());
    await Promise.all(stale.map((name) => store.remove(name)));
  }

  private get stopped(): boolean {
    return this.life.signal.aborted;
  }

  /** Server shutdown: stops the running window and master (their ffmpeg) and refuses new drafts. */
  async stop(): Promise<void> {
    this.life.abort();
    const runs = [this.videoRun, this.audioRun].filter((run) => run !== undefined);
    for (const run of runs) run.supersede(DRAFT_STOPPED);
    await Promise.all(runs.map((run) => run.done));
  }

  async draft(req: DraftRequest, signal?: AbortSignal): Promise<Result<DraftAnswer, EngineError>> {
    if (this.stopped) return err(DRAFT_STOPPED);
    if (cancelled(signal)) return err(DRAFT_CANCELLED);
    await this.start();
    const prepared = await prepareDraft(this.deps, req);
    if (!prepared.ok) return prepared;
    // Checked again after the awaits, before any running draft is joined or replaced.
    if (cancelled(signal)) return err(DRAFT_CANCELLED);
    // A call without a signal never leaves the window's run; with one, only its own abort does.
    const own = signal ?? new AbortController().signal;
    const p = prepared.value;
    // The master is joined with the service's lifetime, not the caller's signal: it stops only
    // when a new audio key replaces it or the server stops (the Studio aborts a seek's old call,
    // which must not kill a cold master).
    const audio = req.audio ? this.safeAudio(p, this.life.signal) : undefined;
    const video = await this.videoOf(req, p, own);
    if (!video.ok) return video;
    if (audio === undefined) return ok(video.value);
    const sound = await untilAborted(audio, own);
    return sound === undefined
      ? err(DRAFT_CANCELLED)
      : ok({ ...video.value, ...audioFields(sound) });
  }

  /** The audio join never rejects, so a caller that returns early leaves no stray rejection. */
  private safeAudio(p: Prepared, signal: AbortSignal): Promise<Result<Audio, EngineError>> {
    return this.audioOf(p, signal).catch((cause: unknown) => {
      this.deps.logger.error('draft audio crashed', { name: p.audio, error: stackOf(cause) });
      return err(engineError('INTERNAL', `The draft audio failed: ${String(cause)}`));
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
    // Never a new run once stopped (stop() may run while a draft prepares): nothing would
    // abort it. audioOf checks the same.
    if (this.stopped) return err(DRAFT_STOPPED);
    const run = live(this.videoRun, p.video) ?? this.replaceVideo(req, p);
    const drawn = await run.join(signal);
    return drawn.ok ? ok({ ...drawn.value, videoPath, cached: false }) : drawn;
  }

  /** Latest wins: the running window stops and this one starts. */
  private replaceVideo(req: DraftRequest, p: Prepared): SharedRun<DraftMeta> {
    this.videoRun?.supersede();
    const { renderer } = this.deps;
    const { startMs, endMs, stride, scale } = req;
    const window = { plan: p.plan, analysis: p.analysis, canvas: p.canvas, look: p.look };
    const ask = { ...window, startMs, endMs, stride, scale };
    this.videoRun = this.newRun(p.video, (outPath, signal) =>
      renderer.video({ ...ask, outPath, signal }),
    );
    return this.videoRun;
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
    if (this.stopped) return err(DRAFT_STOPPED);
    const run = live(this.audioRun, p.audio) ?? this.replaceAudio(p);
    const built = await run.join(signal);
    return built.ok ? ok({ ...built.value, path }) : built;
  }

  /** A new audio key stops the old build (only another audio key does). */
  private replaceAudio(p: Prepared): SharedRun<AudioMeta> {
    this.audioRun?.supersede();
    const { renderer } = this.deps;
    const ask = {
      plan: p.plan,
      analysis: p.analysis,
      ...(p.voice === undefined ? {} : { voice: p.voice }),
    };
    this.audioRun = this.newRun(p.audio, (outPath, signal) =>
      renderer.audio({ ...ask, outPath, signal }),
    );
    return this.audioRun;
  }

  /**
   * A run that renders into its own `<name>.<runId>` and moves it into place when done. A
   * replaced run still unwinding only ever removes its own files, never a newer run's.
   */
  private newRun<T extends DraftMeta | AudioMeta>(
    name: string,
    render: (outPath: string, signal: AbortSignal) => Promise<Result<T, EngineError>>,
  ): SharedRun<T> {
    const { store, clock } = this.deps;
    this.runs += 1;
    const own = `${name}.r${clock.now().toString(36)}${String(this.runs)}`;
    return new SharedRun(name, name, async (signal) => {
      this.writing.add(own);
      try {
        return await this.logged({ name, signal }, async () => {
          await store.ready();
          const made = await render(store.pathOf(own), signal);
          if (made.ok) await this.saved({ own, name }, made.value);
          return made;
        });
      } finally {
        this.writing.delete(own);
        // Best effort: a temp file Windows still holds (EPERM) never fails a finished draft;
        // a leftover is swept by pruning or by start().
        await Promise.all(
          [own, `${own}.part`].map((file) => store.remove(file).catch(() => undefined)),
        );
      }
    });
  }

  /**
   * Runs one draft's work and logs what went wrong: a throw is a bug (logged with its stack,
   * answered INTERNAL); an engine error is logged only when the run was not stopped, since a
   * replaced or cancelled run's killed ffmpeg is normal while the user scrubs.
   */
  private async logged<T>(
    run: { name: string; signal: AbortSignal },
    work: () => Promise<Result<T, EngineError>>,
  ): Promise<Result<T, EngineError>> {
    const { logger } = this.deps;
    try {
      const made = await work();
      if (!made.ok && !run.signal.aborted) {
        const { code, message } = made.error;
        logger.warn('draft failed', { name: run.name, code, message });
      }
      return made;
    } catch (cause) {
      logger.error('draft crashed', { name: run.name, error: stackOf(cause) });
      return err(DRAFT_CRASHED);
    }
  }

  /** The saved meta of a finished draft file, or undefined when there is none. */
  private async cached(name: string): Promise<unknown> {
    const { store } = this.deps;
    return (await store.exists(name)) ? store.readMeta(name) : undefined;
  }

  /** Moves a finished draft into place, saves its meta, then prunes, keeping files in use. */
  private async saved(file: { own: string; name: string }, meta: DraftMeta | AudioMeta) {
    const { store, logger } = this.deps;
    await store.rename(file.own, file.name);
    await store.writeMeta(file.name, meta);
    const inUse = [file.name, this.videoRun?.name, this.audioRun?.name].filter(
      (used): used is string => used !== undefined,
    );
    const keep = new Set([...this.writing, ...inUse.flatMap((used) => [used, `${used}.json`])]);
    try {
      const prune = draftsToPrune(await store.list(), keep);
      await Promise.all(prune.map((gone) => store.remove(gone)));
    } catch (cause) {
      logger.warn('draft cache prune failed', { reason: String(cause) });
    }
  }
}
