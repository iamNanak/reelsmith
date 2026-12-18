/** Shared set-up for the DraftService tests: a deferred renderer, a memory store, a work store. */
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { afterEach, beforeEach, vi } from 'vitest';
import { createMemoryDraftStore } from '../../src/adapters/fakes/memory-draft-store.adapter.js';
import { createFsWorkStore } from '../../src/adapters/fs-work-store.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createNodeHasher, createSystemClock } from '../../src/adapters/system.adapter.js';
import { DraftService, type DraftRequest } from '../../src/application/draft-reel.js';
import type {
  DraftAudio,
  DraftAudioRequest,
  DraftRenderer,
  DraftVideo,
  DraftVideoRequest,
} from '../../src/ports/draft-renderer.port.js';
import type { Logger } from '../../src/ports/logger.port.js';
import type { WorkStore } from '../../src/ports/work-store.port.js';

type LogFn = Logger['error'];
import { exampleAnalysis, examplePlan } from '../fixtures.js';

interface Call<Req, T> {
  readonly req: Req;
  finish(value?: T): void;
  fail(error: EngineError): void;
  /** The renderer throws (a bug in the engine), instead of answering a result. */
  crash(cause: Error): void;
}

export const VIDEO: DraftVideo = {
  firstFrame: 0,
  frameCount: 90,
  fps: { num: 15, den: 1 },
  startMs: 0,
  endMs: 6_000,
  mime: 'video/mp4; codecs="avc1.64002A"',
};
export const AUDIO: DraftAudio = { mime: 'audio/mp4; codecs="mp4a.40.2"', primingSec: 0.044 };

/** A renderer whose calls finish when the test says so (or answer ABORTED on their signal). */
function deferredRenderer(store: ReturnType<typeof createMemoryDraftStore>) {
  const videos: Call<DraftVideoRequest, DraftVideo>[] = [];
  const audios: Call<DraftAudioRequest, DraftAudio>[] = [];
  function deferred<Req extends { outPath: string; signal?: AbortSignal }, T>(
    calls: Call<Req, T>[],
    fallback: T,
  ) {
    return (req: Req): Promise<Result<T, EngineError>> =>
      new Promise((resolve, reject) => {
        req.signal?.addEventListener('abort', () => {
          resolve(err(engineError('ABORTED', 'Render was cancelled.')));
        });
        calls.push({
          req,
          finish: (value) => {
            store.write(basename(req.outPath), 1_000);
            resolve(ok(value ?? fallback));
          },
          fail: (error) => {
            resolve(err(error));
          },
          crash: (cause) => {
            reject(cause);
          },
        });
      });
  }
  const renderer: DraftRenderer = {
    video: deferred(videos, VIDEO),
    audio: deferred(audios, AUDIO),
  };
  return { renderer, videos, audios };
}

/** A run writes `<name>.<runId>` and moves it to `<name>` when done. */
export const finalPath = (outPath: string | undefined): string =>
  (outPath ?? '').replace(/\.r[0-9a-z]+$/, '');

/** Calls the service has made to its file, work and draft stores that have not answered yet. */
let pendingIo = 0;

/** The port with each promise-returning method counted in `pendingIo` until it answers. */
function tracked<T extends object>(port: T): T {
  return new Proxy(port, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(value, target, args);
        if (!(result instanceof Promise)) return result;
        pendingIo += 1;
        return result.finally(() => {
          pendingIo -= 1;
        });
      };
    },
  });
}

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SETTLE_CAP_MS = 2_000;

/**
 * Waits until the service is idle: no store or file call in flight on two checks in a row (so it
 * is waiting on the renderer, or done). A fixed 20 ms wait was not enough on slow CI runners,
 * where disk calls took longer and a test touched a renderer call that did not exist yet.
 */
export async function settle(): Promise<void> {
  await tick(20);
  let quiet = 0;
  for (let waited = 0; quiet < 2 && waited < SETTLE_CAP_MS; waited += 10) {
    quiet = pendingIo === 0 ? quiet + 1 : 0;
    await tick(10);
  }
}

let home: string;
let work: WorkStore;

async function savePlan(planId: string, plan: EditPlan): Promise<void> {
  await work.savePlan({ analysisId: plan.source.analysisId, planId, plan });
}

/**
 * Registers a temp REELSMITH_HOME with saved plans: pl-one, pl-two (differing in captions) and
 * pl-quiet (pl-one without its music track).
 */
export function useDraftHome(): void {
  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-draft-')));
    work = createFsWorkStore(home);
    const clipPath = join(home, 'take1.mov');
    await writeFile(clipPath, 'fake clip bytes');
    const facts = await createNodeFileInspector().inspect(clipPath);
    if (!facts.ok) throw new Error(facts.error.message);
    const base = exampleAnalysis();
    const analysis = { ...base, media: { ...base.media, path: clipPath } };
    await work.saveAnalysis({
      analysis,
      stamp: { sizeBytes: facts.value.sizeBytes, mtimeMs: facts.value.mtimeMs },
    });
    const source = { kind: 'clip', path: clipPath, analysisId: analysis.id };
    await savePlan('pl-one', examplePlan({ source }));
    const captions = { enabled: true, emphasis: [], overrides: [{ word: 2, text: 'HI' }] };
    await savePlan('pl-two', examplePlan({ source, captions }));
    const quiet = { ...examplePlan({ source }).audio, music: undefined };
    await savePlan('pl-quiet', examplePlan({ source, audio: quiet }));
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });
}

/** The service on the deferred renderer, or on `renderer` when a test needs its own. */
export function service(over: { renderer?: DraftRenderer } = {}) {
  const stamps = { style: 'style-1', shots: 'none', sounds: 'sounds-1', beats: 'beats-1' };
  const store = createMemoryDraftStore();
  const fake = deferredRenderer(store);
  const logger = { info: vi.fn<LogFn>(), warn: vi.fn<LogFn>(), error: vi.fn<LogFn>() };
  const inputs = {
    engine: '1:test',
    styleStamp: vi.fn(() => Promise.resolve(stamps.style)),
    shotsStamp: vi.fn(() => Promise.resolve(stamps.shots)),
    soundsStamp: vi.fn(() => Promise.resolve(stamps.sounds)),
    beatsStamp: vi.fn(() => Promise.resolve(stamps.beats)),
  };
  const drafts = new DraftService({
    renderer: over.renderer ?? fake.renderer,
    store: tracked(store),
    work: tracked(work),
    files: tracked(createNodeFileInspector()),
    hasher: createNodeHasher(),
    clock: createSystemClock(),
    logger,
    inputs,
  });
  return { drafts, store, stamps, inputs, logger, ...fake };
}

export const ask = (over: Partial<DraftRequest> = {}): DraftRequest => ({
  planId: 'pl-one',
  startMs: 0,
  endMs: 6_000,
  scale: 0.5,
  stride: 'auto',
  options: {},
  look: {},
  audio: false,
  ...over,
});
