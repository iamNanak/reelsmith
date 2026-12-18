/**
 * Composition root, draft half: the real draft renderer's engines and the stamps of what a
 * draft depends on besides its plan. Imports only the leaf container-clips.ts (never
 * container-real.ts or container.ts), so there is no import cycle.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_ASSETS_DIR, type DraftSink, type FrameSource } from '@reelsmith/encode';
import { createFakeDraftRenderer } from './adapters/fakes/fake-draft-renderer.adapter.js';
import { createFsDraftStore } from './adapters/fs-draft-store.adapter.js';
import {
  createRealDraftRenderer,
  type DraftEngines,
} from './adapters/real/real-draft-renderer.adapter.js';
import { DraftService } from './application/draft-reel.js';
import { renderWithClips, sharedEngines, type ReelParts } from './container-clips.js';
import { DRAFT_FORMAT } from './domain/draft-key.js';
import type { Clock } from './ports/clock.port.js';
import type { DraftInputs } from './ports/draft-inputs.port.js';
import type { DraftRenderer } from './ports/draft-renderer.port.js';
import type { Logger } from './ports/logger.port.js';
import type { FileInspector, Hasher, WorkStore } from './ports/work-store.port.js';

/**
 * The reel's engines with encode's draft encoder and audio master instead of the reel encoder.
 * B-roll clip readers always read forward (maxSkipFrames Infinity), so a draft window's clip
 * frames are the ones the full render decodes, wherever the window starts.
 */
export function draftEngines(parts: ReelParts): DraftEngines<FrameSource, DraftSink> {
  const { encode, renderer, workDir, music } = parts;
  const clipOptions = { maxSkipFrames: Number.POSITIVE_INFINITY };
  return {
    ...sharedEngines(parts),
    render: renderWithClips(encode, renderer, { workDir, music, clipOptions }),
    openDraftEncoder: (req) => encode.openDraftEncoder(req),
    renderReelAudio: (req) => encode.renderReelAudio(req),
  };
}

/** The packages whose code draws a draft's pixels and samples (in src/ or dist/ alike). */
export const ENGINE_PACKAGE_DIRS: readonly string[] = ['render', 'encode', 'viz'].map((name) =>
  fileURLToPath(new URL(`../../${name}/`, import.meta.url)),
);

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

/** Every file under `dir` as `<relative path> <size>:<mtime>`, sorted; [] when it is absent or unreadable. */
async function fileLines(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = entries.filter((entry) => entry.isFile());
  const lines = await Promise.all(
    files.map(async (entry) => {
      const path = join(entry.parentPath, entry.name);
      // A file removed (or unreadable) mid-walk is skipped: a stamp never fails a draft.
      const facts = await stat(path).catch(() => undefined);
      return facts && `${relative(dir, path)} ${String(facts.size)}:${String(facts.mtimeMs)}`;
    }),
  );
  return lines.filter((line) => line !== undefined).sort();
}

/** package.json's name and version; {} when it is not JSON (a half-written file). */
function parsedPackage(json: string): { name?: unknown; version?: unknown } {
  try {
    return JSON.parse(json) as { name?: unknown; version?: unknown };
  } catch {
    return {};
  }
}

const digest = (lines: readonly string[]): string =>
  createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex').slice(0, 24);

/** One package as `<name>@<version>:<hash of its src/ and dist/ files>`. */
async function packageStamp(dir: string): Promise<string> {
  const json = await readFile(join(dir, 'package.json'), 'utf8').catch(() => '{}');
  const meta = parsedPackage(json);
  const [src, dist] = await Promise.all([
    fileLines(join(dir, 'src')),
    fileLines(join(dir, 'dist')),
  ]);
  const lines = [...src.map((l) => `src/${l}`), ...dist.map((l) => `dist/${l}`)];
  const name = typeof meta.name === 'string' ? meta.name : dir;
  const version = typeof meta.version === 'string' ? meta.version : '0';
  return `${name}@${version}:${digest(lines)}`;
}

/**
 * The draft key's engine version: DRAFT_FORMAT, and each engine package's version and the
 * sizes and times of its built and source files. SERVER_VERSION is fixed, so it cannot be used;
 * a rebuilt or edited engine changes this and never serves an old draft.
 */
export async function draftEngineVersion(packageDirs: readonly string[]): Promise<string> {
  const stamps = await Promise.all(packageDirs.map(packageStamp));
  return [String(DRAFT_FORMAT), ...stamps].join('|');
}

/** A style folder's template files, hashed; 'none' for a missing folder or an unsafe id. */
async function styleStamp(stylesDir: string, styleId: string): Promise<string> {
  if (!SAFE_NAME.test(styleId) || styleId.startsWith('.')) return 'none';
  const lines = await fileLines(join(stylesDir, styleId));
  return lines.length === 0 ? 'none' : digest(lines);
}

/** `<workDir>/<analysisId>/shots.json` as `<size>:<mtime>`, or 'none'. */
async function shotsStamp(workDir: string, analysisId: string): Promise<string> {
  if (!SAFE_NAME.test(analysisId)) return 'none';
  const stamp = await fileStamp(join(workDir, analysisId, 'shots.json'));
  return stamp === 'missing' ? 'none' : stamp;
}

/** One file as `<size>:<mtime>`, or 'missing'. */
async function fileStamp(path: string | undefined): Promise<string> {
  const facts = path === undefined ? undefined : await stat(path).catch(() => undefined);
  return facts === undefined ? 'missing' : `${String(facts.size)}:${String(facts.mtimeMs)}`;
}

export interface DraftInputDirs {
  readonly workDir: string;
  readonly stylesDir: string;
  readonly packageDirs?: readonly string[];
  /** The bundled sound effects (default: encode's assets/sfx). */
  readonly soundsDir?: string;
  /** The installed music file of a track id; undefined when it is not installed. */
  readonly musicPath?: (trackId: string) => string | undefined;
  /** The catalogue's beat facts of a track id as one line; undefined when it is not listed. */
  readonly musicBeats?: (trackId: string) => string | undefined;
}

/** The music file and the sound effects folder, as one stamp. */
async function soundsStamp(
  dirs: DraftInputDirs,
  req: { readonly musicTrackId?: string },
): Promise<string> {
  const track = req.musicTrackId;
  const [music, sfx] = await Promise.all([
    track === undefined ? 'none' : fileStamp(dirs.musicPath?.(track)),
    fileLines(dirs.soundsDir ?? join(BUNDLED_ASSETS_DIR, 'sfx')).then(digest),
  ]);
  return `music ${music}|sfx ${sfx}`;
}

/** The draft inputs on disk; the engine version is read once, here. */
export async function createDraftInputs(dirs: DraftInputDirs): Promise<DraftInputs> {
  return {
    engine: await draftEngineVersion(dirs.packageDirs ?? ENGINE_PACKAGE_DIRS),
    styleStamp: (styleId) => styleStamp(dirs.stylesDir, styleId),
    shotsStamp: (analysisId) => shotsStamp(dirs.workDir, analysisId),
    soundsStamp: (req) => soundsStamp(dirs, req),
    beatsStamp: (trackId) => Promise.resolve(dirs.musicBeats?.(trackId) ?? 'none'),
  };
}

/** A catalogue track's beat facts (what renderBeats reads), as one line; undefined when unlisted. */
function beatFacts(music: ReelParts['music'], trackId: string): string | undefined {
  const listed = music.list();
  const track = listed.ok ? listed.value.find((t) => t.track.id === trackId)?.track : undefined;
  if (track === undefined) return undefined;
  const { bpm, firstBeatMs, durationMs, beatStrength } = track;
  return [bpm, firstBeatMs, durationMs, beatStrength ?? 'none'].map(String).join(':');
}

/** Real mode's draft adapters: the renderer and the inputs its keys stamp. */
export async function realDraftAdapters(
  parts: ReelParts,
  stylesDir: string,
): Promise<{ draftRenderer: DraftRenderer; draftInputs: DraftInputs }> {
  const musicPath = (trackId: string): string | undefined => {
    const path = parts.music.trackPath(trackId);
    return path.ok ? path.value : undefined;
  };
  const musicBeats = (trackId: string): string | undefined => beatFacts(parts.music, trackId);
  const dirs = { workDir: parts.workDir, stylesDir, musicPath, musicBeats };
  return {
    draftRenderer: createRealDraftRenderer(draftEngines(parts)),
    draftInputs: await createDraftInputs(dirs),
  };
}

/** Fake mode's draft adapters: placeholder files, and stamps that never change. */
export function fakeDraftAdapters(): { draftRenderer: DraftRenderer; draftInputs: DraftInputs } {
  const none = (): Promise<string> => Promise.resolve('none');
  return {
    draftRenderer: createFakeDraftRenderer(),
    draftInputs: {
      engine: `${String(DRAFT_FORMAT)}|fake`,
      styleStamp: none,
      shotsStamp: none,
      soundsStamp: none,
      beatsStamp: none,
    },
  };
}

/** What draftServiceFor reads from the container's adapters. */
export interface DraftWiring {
  readonly draftRenderer?: DraftRenderer;
  readonly draftInputs?: DraftInputs;
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly clock: Clock;
  readonly logger: Logger;
}

/**
 * The draft service, its cache in `<REELSMITH_HOME>/.work/drafts` (inside the home, so the
 * Studio's media route serves it); none when the engine has no draft renderer.
 */
export function draftServiceFor(a: DraftWiring): { drafts?: DraftService } {
  const { draftRenderer: renderer, draftInputs: inputs } = a;
  if (renderer === undefined || inputs === undefined) return {};
  const store = createFsDraftStore(join(a.work.workDir, 'drafts'));
  const { work, files, hasher, clock, logger } = a;
  return {
    drafts: new DraftService({ renderer, store, inputs, work, files, hasher, clock, logger }),
  };
}
