/**
 * Composition root: the only place concrete adapters are created and wired to ports.
 * Tools and use cases receive their dependencies from here. When the engine packages land,
 * 'real' mode wires @reelsmith/analyze, render and encode here and nowhere else.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { createFakeClipAnalyzer } from './adapters/fakes/fake-clip-analyzer.adapter.js';
import {
  createFakeFrameGrabber,
  createFakeMusicLibrary,
  createFakeSlotValidator,
  createFakeStyleCatalog,
} from './adapters/fakes/fake-engine.adapter.js';
import { createFakeReelRenderer } from './adapters/fakes/fake-reel-renderer.adapter.js';
import { createFileEngineLock } from './adapters/file-engine-lock.adapter.js';
import { createFsJobStore } from './adapters/fs-job-store.adapter.js';
import { createFsWorkStore } from './adapters/fs-work-store.adapter.js';
import { createJsonLogger } from './adapters/json-logger.adapter.js';
import { createNodeFileInspector } from './adapters/node-file-inspector.adapter.js';
import {
  createNodeHasher,
  createNodeProcessInfo,
  createSystemClock,
} from './adapters/system.adapter.js';
import { createAnalyzeWorker } from './application/analyze-clip.js';
import { JobBook } from './application/job-book.js';
import { JobQueue } from './application/job-queue.js';
import { createRenderWorker } from './application/render-reel.js';
import type { Services } from './application/services.js';
import { readConfig, type ServerConfig } from './domain/config.js';
import type { MusicLibrary, SlotValidator, StyleCatalog } from './ports/catalog.port.js';
import type { ClipAnalyzer } from './ports/clip-analyzer.port.js';
import type { Clock } from './ports/clock.port.js';
import type { FrameGrabber } from './ports/frame-grabber.port.js';
import type { EngineLock, JobStore, ProcessInfo } from './ports/job-store.port.js';
import type { Logger } from './ports/logger.port.js';
import type { ReelRenderer } from './ports/reel-renderer.port.js';
import type { FileInspector, Hasher, WorkStore } from './ports/work-store.port.js';

export const SERVER_NAME = 'reelsmith';
export const SERVER_VERSION = '0.0.0';

/** Every port; tests replace any of them through `overrides`. */
export interface Adapters {
  readonly logger: Logger;
  readonly clock: Clock;
  readonly processInfo: ProcessInfo;
  readonly hasher: Hasher;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly jobStore: JobStore;
  readonly lock: EngineLock;
  readonly analyzer: ClipAnalyzer;
  readonly renderer: ReelRenderer;
  readonly grabber: FrameGrabber;
  readonly validator: SlotValidator;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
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
  /** How often waiters re-read jobs from another process, and lock retries (ms). */
  readonly pollMs?: number;
}

export interface Container {
  readonly serverName: string;
  readonly serverVersion: string;
  readonly services: Services;
  /** Recovers jobs left by a stopped server. Call once before serving. */
  start(): Promise<void>;
}

export function createContainer(options: ContainerOptions): Result<Container, EngineError> {
  if (options.mode === 'real') {
    return err(
      engineError(
        'ENGINE_NOT_WIRED',
        'The real engine (analyze, render, encode) is not wired into the Reelsmith MCP server yet.',
        'Start the server with REELSMITH_FAKE=1 to use the fake engine until the engine packages land.',
      ),
    );
  }
  const homeDir = options.homeDir ?? homedir();
  const config = readConfig(options.env ?? process.env, homeDir);
  const adapters = { ...fakeAdapters({ config, options }), ...options.overrides };
  for (const warning of config.warnings) {
    adapters.logger.warn(warning);
  }
  return ok(assemble({ adapters, config, homeDir, pollMs: options.pollMs }));
}

function fakeAdapters(req: { config: ServerConfig; options: ContainerOptions }): Adapters {
  const { config, options } = req;
  const infra = infraAdapters(config, options);
  const stepMs = options.fakeStepMs ?? config.fakeStepMs;
  const ffmpegPath = findBinary('ffmpeg');
  return {
    ...infra,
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
    music: createFakeMusicLibrary(),
  };
}

type InfraAdapters = Omit<
  Adapters,
  'analyzer' | 'renderer' | 'grabber' | 'validator' | 'styles' | 'music'
>;

function infraAdapters(config: ServerConfig, options: ContainerOptions): InfraAdapters {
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
    jobStore: createFsJobStore(join(work.workDir, 'jobs')),
    lock: createFileEngineLock(join(work.workDir, 'engine.lock'), processInfo),
  };
}

function assemble(req: {
  adapters: Adapters;
  config: ServerConfig;
  homeDir: string;
  pollMs: number | undefined;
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
  const workers = {
    analyze: createAnalyzeWorker({ analyzer: a.analyzer, files: a.files, work: a.work }),
    render: createRenderWorker({ renderer: a.renderer, files: a.files, work: a.work }),
  };
  const queue = new JobQueue({ book, workers, lockRetryMs: pollMs, ...pick(a) });
  const services: Services = { ...a, config, homeDir, queue };
  return {
    serverName: SERVER_NAME,
    serverVersion: SERVER_VERSION,
    services,
    start: async () => {
      await queue.recover();
      a.logger.info('reelsmith mcp ready', {
        home: config.home,
        waitMs: config.waitMs,
        fake: true,
      });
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

function findBinary(name: string): string | undefined {
  const dirs = [...(process.env['PATH'] ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin'];
  return dirs
    .filter((dir) => dir !== '')
    .map((dir) => join(dir, name))
    .find((path) => existsSync(path));
}
