/**
 * Composition root, real half: wires @reelsmith/analyze, encode, render and platform into the
 * engine ports. Only container.ts calls this. A missing or unfit ffmpeg is the one start-up
 * failure (every tool then answers TOOL_MISSING); a missing whisper model or whisper-cli is
 * reported by analyze when it runs (MODEL_MISSING / TOOL_MISSING with the download or install
 * hint), and a missing Vision helper only costs the person mask (a logged warning).
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAnalyzer,
  createNodeAnalyzeDeps,
  defaultModelDirs,
  personMaskPath,
} from '@reelsmith/analyze';
import { createEncode, createNodeOutputFs, type Encode } from '@reelsmith/encode';
import {
  createNodeProcessRunner,
  createNodeWorkFs,
  findBinary,
  type WorkFs,
} from '@reelsmith/platform';
import { createRenderer, type Renderer } from '@reelsmith/render';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { createEmptyMusicLibrary } from './adapters/real/empty-music-library.adapter.js';
import { createRealClipAnalyzer } from './adapters/real/real-clip-analyzer.adapter.js';
import { createRealFrameGrabber } from './adapters/real/real-frame-grabber.adapter.js';
import { createRealReelRenderer } from './adapters/real/real-reel-renderer.adapter.js';
import { createRealSlotValidator } from './adapters/real/real-slot-validator.adapter.js';
import { createRealStyleCatalog } from './adapters/real/real-style-catalog.adapter.js';
import type { MusicLibrary, SlotValidator, StyleCatalog } from './ports/catalog.port.js';
import type { ClipAnalyzer } from './ports/clip-analyzer.port.js';
import type { FrameGrabber } from './ports/frame-grabber.port.js';
import type { Logger } from './ports/logger.port.js';
import type { ReelRenderer } from './ports/reel-renderer.port.js';

/** The engine ports; fake and real mode each provide all of them. */
export interface EngineAdapters {
  readonly analyzer: ClipAnalyzer;
  readonly renderer: ReelRenderer;
  readonly grabber: FrameGrabber;
  readonly validator: SlotValidator;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
}

type Env = Readonly<Record<string, string | undefined>>;

export interface RealEngineOptions {
  readonly env: Env;
  readonly homeDir: string;
  /** `<REELSMITH_HOME>/.work`: analyses (and person masks) live here. */
  readonly workDir: string;
  readonly logger: Logger;
  /** Defaults to platform's findBinary (PATH, /opt/homebrew/bin, /usr/local/bin). */
  readonly findBinary?: BinaryLookup;
}

export type BinaryLookup = (name: string, env: NodeJS.ProcessEnv) => Promise<string | undefined>;

/** Builds the real engine, or the TOOL_MISSING error every tool should answer with. */
export async function createRealEngine(
  options: RealEngineOptions,
): Promise<Result<EngineAdapters, EngineError>> {
  const fs = createNodeWorkFs();
  const encode = await openEncode(options, fs);
  if (!encode.ok) {
    return encode;
  }
  const toolchain = await encode.value.checkToolchain();
  if (!toolchain.ok) {
    return toolchain;
  }
  const stylesDir = stylesDirFrom(options.env);
  options.logger.info('real engine ready', {
    ffmpeg: toolchain.value.ffmpegVersion,
    stylesDir,
  });
  const renderer = createRenderer({ stylesDir });
  const analyzeDeps = await createNodeAnalyzeDeps({
    modelDirs: defaultModelDirs({ ...options.env }, options.homeDir),
  });
  return ok({
    analyzer: createRealClipAnalyzer({
      engine: createAnalyzer(analyzeDeps),
      logger: options.logger,
    }),
    renderer: reelRenderer({ encode: encode.value, renderer, fs, workDir: options.workDir }),
    grabber: createRealFrameGrabber(encode.value),
    validator: createRealSlotValidator(renderer),
    styles: createRealStyleCatalog(renderer),
    music: createEmptyMusicLibrary(),
  });
}

async function openEncode(
  options: RealEngineOptions,
  fs: WorkFs,
): Promise<Result<Encode, EngineError>> {
  const lookup = options.findBinary ?? findBinary;
  const [ffmpegPath, ffprobePath] = await Promise.all([
    lookup('ffmpeg', { ...options.env }),
    lookup('ffprobe', { ...options.env }),
  ]);
  if (ffmpegPath === undefined || ffprobePath === undefined) {
    return err(
      engineError(
        'TOOL_MISSING',
        'Reelsmith needs ffmpeg and ffprobe, and they were not found on PATH, in /opt/homebrew/bin or in /usr/local/bin.',
        'Install them with: brew install ffmpeg — then restart the agent app so the Reelsmith server starts again.',
      ),
    );
  }
  const runner = createNodeProcessRunner();
  return ok(createEncode({ runner, ffmpegPath, ffprobePath, fs: createNodeOutputFs(fs) }));
}

function reelRenderer(parts: {
  encode: Encode;
  renderer: Renderer;
  fs: WorkFs;
  workDir: string;
}): ReelRenderer {
  const { encode, renderer, fs, workDir } = parts;
  return createRealReelRenderer({
    openSourceFrames: (req) => encode.openSourceFrames(req),
    openReelEncoder: (req) => encode.openReelEncoder(req),
    render: (req) => renderer.render(req),
    validateStyleSlots: (plan, analysis) => renderer.validateStyleSlots(plan, analysis),
    maskPath: (analysis) => personMaskPath(analysis, workDir),
    exists: (path) => fs.exists(path),
    remove: (path) => fs.remove(path),
  });
}

/**
 * Where styles are read from: REELSMITH_STYLES_DIR, else the repo's `styles/` folder (three
 * folders up from this file, in src/ or dist/). There is deliberately no fallback to render's
 * test fixtures: a test style must never show up in a real style list. Tests and the smoke
 * command point REELSMITH_STYLES_DIR at packages/render/test/fixtures/static-style instead.
 */
export function stylesDirFrom(env: Env): string {
  const fromEnv = env['REELSMITH_STYLES_DIR'];
  if (fromEnv !== undefined && fromEnv.trim() !== '') {
    return resolve(fromEnv);
  }
  return fileURLToPath(new URL('../../../styles/', import.meta.url));
}
