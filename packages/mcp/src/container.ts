/**
 * Composition root: the only place concrete adapters are created and wired to ports.
 * Tools and use cases receive their dependencies from here. 'fake' mode uses in-package fakes
 * (the default for tool tests); 'real' mode wires @reelsmith/analyze, render, encode, viz and
 * clone through container-real.ts.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBinary } from '@reelsmith/platform';
import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { createFakeBackdropMaker } from './adapters/fakes/fake-backdrop-maker.adapter.js';
import { createFakeBrollProbe } from './adapters/fakes/fake-broll-probe.js';
import { createMemoryAssetInstaller } from './adapters/fakes/fake-asset-installer.adapter.js';
import { createFakeClipAnalyzer } from './adapters/fakes/fake-clip-analyzer.adapter.js';
import {
  createFakeAssetCatalog,
  createFakeFrameGrabber,
  createFakeMusicLibrary,
  createFakeSlotValidator,
  createFakeStyleCatalog,
} from './adapters/fakes/fake-engine.adapter.js';
import { createFakeProjectExporter } from './adapters/fakes/fake-project-exporter.adapter.js';
import { createFakeReelRenderer } from './adapters/fakes/fake-reel-renderer.adapter.js';
import { createFakeShareCopier } from './adapters/fakes/fake-share-copier.adapter.js';
import { createFakeClipCutter } from './adapters/fakes/fake-clip-cutter.adapter.js';
import { createFakeShotScanner } from './adapters/fakes/fake-shot-scanner.adapter.js';
import { createFakeClipInspector } from './adapters/fakes/fake-clip-inspector.adapter.js';
import { createFakeLoudnessScanner } from './adapters/fakes/fake-loudness-scanner.adapter.js';
import { createFsFaceTrackReader } from './adapters/fs-face-track-reader.adapter.js';
import { createFakeSubtitleMaker } from './adapters/fakes/fake-subtitle-maker.adapter.js';
import { createFakeStyleLearner } from './adapters/fakes/fake-style-learner.adapter.js';
import { createFileEngineLock } from './adapters/file-engine-lock.adapter.js';
import { createFsClipStore } from './adapters/fs-clip-store.adapter.js';
import { createFsJobStore } from './adapters/fs-job-store.adapter.js';
import { createFsWorkStore } from './adapters/fs-work-store.adapter.js';
import { createJsonLogger } from './adapters/json-logger.adapter.js';
import { createNodeFileInspector } from './adapters/node-file-inspector.adapter.js';
import {
  createNodeHasher,
  createNodeProcessInfo,
  createSystemClock,
} from './adapters/system.adapter.js';
import { createVizVisualCatalog } from './adapters/viz-visual-catalog.adapter.js';
import { createAnalyzeWorker } from './application/analyze-clip.js';
import { createCloneWorker } from './application/clone-style.js';
import { createExportProjectWorker } from './application/export-project.js';
import { createCutWorker } from './application/clip-cut.js';
import { createShotsWorker } from './application/find-clips.js';
import { createInstallWorker } from './application/install-assets.js';
import { JobBook } from './application/job-book.js';
import { JobQueue, type JobWorker } from './application/job-queue.js';
import { createRenderWorker } from './application/render-worker.js';
import { createStoryWorker } from './application/story-worker.js';
import type { Services } from './application/services.js';
import { assetDirsFor, createBrollKit, createRealAssetInstaller } from './container-assets.js';
import { draftServiceFor, fakeDraftAdapters } from './container-draft.js';
import { createRealEngine, type BinaryLookup, type EngineAdapters } from './container-real.js';
import { readConfig, type ServerConfig } from './domain/config.js';
import type { JobKind } from './domain/job.js';
import type { AssetInstaller } from './ports/asset-installer.port.js';
import type { BrollGenerator } from './ports/broll-generator.port.js';
import type { BrollLibrary } from './ports/broll-library.port.js';
import type { ClipStore } from './ports/clip-store.port.js';
import type { ReceiptSource } from './ports/receipt-source.port.js';
import type { Clock } from './ports/clock.port.js';
import type { EngineLock, JobStore, ProcessInfo } from './ports/job-store.port.js';
import type { Logger } from './ports/logger.port.js';
import type { FileInspector, Hasher, WorkStore } from './ports/work-store.port.js';

export const SERVER_NAME = 'reelsmith';
export const SERVER_VERSION = '0.0.0';

/** Every port; tests replace any of them through `overrides`. */
export interface Adapters extends EngineAdapters {
  readonly logger: Logger;
  readonly clock: Clock;
  readonly processInfo: ProcessInfo;
  readonly hasher: Hasher;
  readonly files: FileInspector;
  readonly work: WorkStore;
  /** clips.json, covers.json and cover images (find_clips, clip_to_plan). */
  readonly clips: ClipStore;
  readonly jobStore: JobStore;
  readonly lock: EngineLock;
  /** Optional downloads (fonts, models): the real asset store, or in memory in fake mode. */
  readonly installer: AssetInstaller;
  /** B-roll pictures: the user's folder and CC0 web pictures, or deterministic fakes. */
  readonly broll: BrollLibrary;
  readonly receipts: ReceiptSource;
  readonly generator: BrollGenerator;
}

export interface ContainerOptions {
  readonly mode: 'real' | 'fake';
  /** Defaults to process.env. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Defaults to the user's home folder; `~` in paths expands to it. */
  readonly homeDir?: string;
  /** Log lines go here (and to `<home>/.work/logs/mcp.log`). Defaults to stderr, never stdout. */
  readonly logStream?: { write(line: string): unknown };
  readonly overrides?: Partial<Adapters>;
  /** Fake engine speed: pause per progress step; defaults to REELSMITH_FAKE_STEP_MS. */
  readonly fakeStepMs?: number;
  /** Real mode: how ffmpeg and ffprobe are found. Tests use it to simulate a machine without them. */
  readonly findBinary?: BinaryLookup;
  /** How often waiters re-read jobs from another process, and lock retries (ms). */
  readonly pollMs?: number;
}

export interface Container {
  readonly serverName: string;
  readonly serverVersion: string;
  readonly services: Services;
  /** Recovers jobs left by a stopped server. Call once before serving. */
  start(): Promise<void>;
  /** Server shutdown: ends running drafts so no ffmpeg outlives the server. */
  stop(): Promise<void>;
}

/**
 * Builds every adapter for the mode. Real mode finds ffmpeg and checks it once here; when it
 * is missing or unfit the result is that TOOL_MISSING error, and main.ts serves tools that
 * all answer with it (the server still starts). Engine adapters in `overrides` replace the
 * real ones before anything is looked up, so tests can run real mode without the engine.
 */
export async function createContainer(
  options: ContainerOptions,
): Promise<Result<Container, EngineError>> {
  const homeDir = options.homeDir ?? homedir();
  const env = options.env ?? process.env;
  const config = readConfig(env, homeDir, process.platform);
  const installer = createInstaller(options, { env, homeDir });
  const kit = createBrollKit({ real: options.mode === 'real', env, homeDir, config });
  const infra = { ...infraAdapters(config, options), installer, ...kit, ...options.overrides };
  for (const warning of config.warnings) {
    infra.logger.warn(warning);
  }
  const engine =
    options.mode === 'real'
      ? await realEngine({ options, env, homeDir, infra })
      : ok({ ...(await fakeAdapters({ config, options, infra })), ...fakeDraftAdapters() });
  if (!engine.ok) {
    infra.logger.error('reelsmith mcp cannot start its engine', { ...engine.error });
    return err(engine.error);
  }
  const adapters: Adapters = { ...infra, ...engine.value, ...options.overrides };
  return ok(
    assemble({ adapters, config, homeDir, pollMs: options.pollMs, fake: options.mode === 'fake' }),
  );
}

const ENGINE_PORTS = [
  'analyzer',
  'renderer',
  'grabber',
  'validator',
  'styles',
  'music',
  'assets',
  'visuals',
  'learner',
  'backdrops',
  'brollProbe',
] as const;

/** The optional-download store: real on this computer, in memory in fake mode. */
function createInstaller(
  options: ContainerOptions,
  at: { env: Readonly<Record<string, string | undefined>>; homeDir: string },
): AssetInstaller {
  if (options.mode !== 'real') return createMemoryAssetInstaller();
  const lookup = options.findBinary;
  const findTool =
    lookup === undefined ? {} : { findBinary: (name: string) => lookup(name, { ...at.env }) };
  return createRealAssetInstaller(assetDirsFor(at.env, at.homeDir), findTool);
}

async function realEngine(req: {
  options: ContainerOptions;
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  infra: InfraAdapters;
}): Promise<Result<EngineAdapters, EngineError>> {
  const { overrides, findBinary: lookup } = req.options;
  if (overrides !== undefined && ENGINE_PORTS.every((port) => overrides[port] !== undefined)) {
    return ok(overrides as EngineAdapters);
  }
  return createRealEngine({
    env: req.env,
    homeDir: req.homeDir,
    workDir: req.infra.work.workDir,
    logger: req.infra.logger,
    ...(lookup === undefined ? {} : { findBinary: lookup }),
  });
}

async function fakeAdapters(req: {
  config: ServerConfig;
  options: ContainerOptions;
  infra: InfraAdapters;
}): Promise<EngineAdapters> {
  const { config, options, infra } = req;
  const stepMs = options.fakeStepMs ?? config.fakeStepMs;
  const ffmpegPath = await findBinary('ffmpeg');
  return {
    analyzer: createFakeClipAnalyzer({
      examplePath: exampleAnalysisPath(),
      files: infra.files,
      clock: infra.clock,
      stepMs,
    }),
    renderer: createFakeReelRenderer({
      clock: infra.clock,
      stepMs,
      steps: 20,
      ...(ffmpegPath === undefined ? {} : { ffmpegPath }),
    }),
    grabber: createFakeFrameGrabber(),
    validator: createFakeSlotValidator(),
    styles: createFakeStyleCatalog(),
    music: createFakeMusicLibrary(infra.installer),
    assets: createFakeAssetCatalog(),
    visuals: createVizVisualCatalog(),
    learner: createFakeStyleLearner(),
    backdrops: createFakeBackdropMaker(),
    brollProbe: createFakeBrollProbe(),
    shareCopier: createFakeShareCopier(),
    subtitleMaker: createFakeSubtitleMaker(),
    projectExporter: createFakeProjectExporter(),
    shotScanner: createFakeShotScanner({ workDir: infra.work.workDir }),
    loudness: createFakeLoudnessScanner(),
    faceTracks: createFsFaceTrackReader(infra.work.workDir),
    cutter: createFakeClipCutter(),
    clipInspector: createFakeClipInspector(),
  };
}

type InfraAdapters = Omit<Adapters, keyof EngineAdapters>;
type BaseInfra = Omit<InfraAdapters, 'installer' | 'broll' | 'receipts' | 'generator'>;

function infraAdapters(config: ServerConfig, options: ContainerOptions): BaseInfra {
  const work = createFsWorkStore(config.home);
  const processInfo = options.overrides?.processInfo ?? createNodeProcessInfo();
  const logStream = options.logStream ?? process.stderr;
  return {
    logger: createJsonLogger({
      stream: logStream,
      filePath: join(work.workDir, 'logs', 'mcp.log'),
    }),
    clock: createSystemClock(),
    processInfo,
    hasher: createNodeHasher(),
    files: createNodeFileInspector(),
    work,
    clips: createFsClipStore(config.home),
    jobStore: createFsJobStore(join(work.workDir, 'jobs')),
    lock: createFileEngineLock(join(work.workDir, 'engine.lock'), processInfo),
  };
}

/** Renders, plus share copies when the engine has a copier, and covers of clip plans. */
function renderWorker(a: Adapters): JobWorker {
  return createRenderWorker({
    renderer: a.renderer,
    files: a.files,
    work: a.work,
    covers: { clips: a.clips, grabber: a.grabber },
    visuals: a.visuals,
    ...(a.shareCopier === undefined ? {} : { shareCopier: a.shareCopier }),
  });
}

function workersFor(a: Adapters): Readonly<Record<JobKind, JobWorker>> {
  return {
    analyze: createAnalyzeWorker({ analyzer: a.analyzer, files: a.files, work: a.work }),
    render: renderWorker(a),
    clone: createCloneWorker({ learner: a.learner, work: a.work }),
    story: createStoryWorker(a),
    install: createInstallWorker({ installer: a.installer }),
    export: createExportProjectWorker(a),
    shots: createShotsWorker(a),
    cut: createCutWorker(a),
  };
}

function assemble(req: {
  adapters: Adapters;
  config: ServerConfig;
  homeDir: string;
  pollMs: number | undefined;
  fake: boolean;
}): Container {
  const { adapters: a, config, homeDir } = req;
  const pollMs = req.pollMs ?? 500;
  const book = new JobBook({
    store: a.jobStore,
    clock: a.clock,
    logger: a.logger,
    processInfo: a.processInfo,
    pollMs,
  });
  const queue = new JobQueue({ book, workers: workersFor(a), lockRetryMs: pollMs, ...pick(a) });
  const services: Services = { ...a, config, homeDir, queue, ...draftServiceFor(a) };
  return {
    serverName: SERVER_NAME,
    serverVersion: SERVER_VERSION,
    services,
    start: async () => {
      await queue.recover();
      await services.drafts?.start();
      a.logger.info('reelsmith mcp ready', {
        home: config.home,
        waitMs: config.waitMs,
        fake: req.fake,
      });
    },
    stop: async () => {
      await services.drafts?.stop();
    },
  };
}

function pick(a: Adapters) {
  return {
    lock: a.lock,
    clock: a.clock,
    logger: a.logger,
    hasher: a.hasher,
    processInfo: a.processInfo,
  };
}

/** docs/examples/billboard-analysis.json, four folders up from src/ or dist/. */
function exampleAnalysisPath(): string {
  return fileURLToPath(
    new URL('../../../docs/examples/billboard-analysis.json', new URL('.', import.meta.url)),
  );
}
