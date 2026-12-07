import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { parseLoudnorm, type LoudnormMeasurement } from '../domain/loudnorm.js';
import type { MusicProcessing, MusicTrack } from '../domain/music-catalog.js';
import {
  checkProcessedMusic,
  musicGainDb,
  musicLoudnessArgs,
  musicMeasureArgs,
  musicProcessArgs,
  type ProcessedFacts,
} from '../domain/music-recipe.js';
import { parseProbeJson } from '../domain/probe-facts.js';
import type { MusicFiles, OriginalFetcher } from '../ports/music-store.port.js';
import { musicPaths, type MusicPaths, type MusicReceipt } from './music-paths.js';
import { runTool, stdoutText, type ToolDeps } from './run-tool.js';

export interface MusicInstallDeps extends ToolDeps {
  readonly fetchOriginal: OriginalFetcher;
  readonly files: MusicFiles;
}

export interface MusicInstallRequest {
  readonly track: MusicTrack;
  readonly processing: MusicProcessing;
  /** The assets folder (REELSMITH_ASSETS_DIR, else the repo's `assets-cache/`). */
  readonly assetsDir: string;
  readonly signal?: AbortSignal;
}

export interface InstalledMusic {
  readonly path: string;
  readonly receipt: MusicReceipt;
}

/**
 * Installs one catalogue track: the original (sha256-checked) → loudness of the section →
 * the processed FLAC (written as `.part`) → checked by length and loudness, never by bytes
 * (ffmpeg builds differ) → moved into place, receipt written last. A failed check removes
 * the `.part` and answers MUSIC_VERIFY_FAILED.
 */
export async function installMusicTrack(
  deps: MusicInstallDeps,
  req: MusicInstallRequest,
): Promise<Result<InstalledMusic, EngineError>> {
  const paths = musicPaths(req.assetsDir, req);
  await deps.files.makeDir(paths.originalsDir);
  const { source } = req.track;
  const fetched = await deps.fetchOriginal({
    urls:
      source.mirrorUrl === undefined
        ? [source.downloadUrl]
        : [source.downloadUrl, source.mirrorUrl],
    sha256: source.sha256,
    target: paths.original,
    ...signalOf(req),
  });
  if (!fetched.ok) return fetched;
  const measured = await loudness(deps, {
    args: musicMeasureArgs({ ...req, inputPath: paths.original }),
    ...signalOf(req),
  });
  if (!measured.ok) return measured;
  const gainDb = musicGainDb(measured.value, req.processing);
  const made = await makeProcessed(deps, { req, paths, gainDb });
  if (!made.ok) return made;
  return finish(deps, { req, paths, gainDb, expectedLufs: measured.value.inputI + gainDb });
}

function signalOf(req: { readonly signal?: AbortSignal | undefined }): { signal?: AbortSignal } {
  return req.signal === undefined ? {} : { signal: req.signal };
}

async function loudness(
  deps: ToolDeps,
  run: { readonly args: readonly string[]; readonly signal?: AbortSignal },
): Promise<Result<LoudnormMeasurement, EngineError>> {
  const result = await runTool(deps, { tool: 'ffmpeg', args: run.args, options: signalOf(run) });
  return result.ok ? parseLoudnorm(result.value.stderrTail) : result;
}

async function makeProcessed(
  deps: MusicInstallDeps,
  step: { readonly req: MusicInstallRequest; readonly paths: MusicPaths; readonly gainDb: number },
): Promise<Result<void, EngineError>> {
  const { req, paths, gainDb } = step;
  await deps.files.remove(paths.part);
  const args = musicProcessArgs({
    ...req,
    inputPath: paths.original,
    outputPath: paths.part,
    gainDb,
  });
  const result = await runTool(deps, { tool: 'ffmpeg', args, options: signalOf(req) });
  if (result.ok) return ok(undefined);
  await deps.files.remove(paths.part);
  return result;
}

async function processedFacts(
  deps: ToolDeps,
  check: {
    readonly path: string;
    readonly processing: MusicProcessing;
    readonly signal?: AbortSignal;
  },
): Promise<Result<ProcessedFacts, EngineError>> {
  const args = ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', '-i', check.path];
  const probed = await runTool(deps, { tool: 'ffprobe', args, options: signalOf(check) });
  if (!probed.ok) return probed;
  const facts = parseProbeJson(stdoutText(probed.value));
  if (!facts.ok) return facts;
  const measured = await loudness(deps, {
    args: musicLoudnessArgs(check.path, check.processing),
    ...signalOf(check),
  });
  if (!measured.ok) return measured;
  const { inputI, inputTp } = measured.value;
  return ok({ durationMs: facts.value.durationMs, integratedLufs: inputI, truePeakDb: inputTp });
}

async function finish(
  deps: MusicInstallDeps,
  step: {
    readonly req: MusicInstallRequest;
    readonly paths: MusicPaths;
    readonly gainDb: number;
    readonly expectedLufs: number;
  },
): Promise<Result<InstalledMusic, EngineError>> {
  const { req, paths } = step;
  const facts = await processedFacts(deps, { ...req, path: paths.part });
  const problems = facts.ok ? checkProcessedMusic({ ...req, ...step, facts: facts.value }) : [];
  if (!facts.ok || problems.length > 0) {
    await deps.files.remove(paths.part);
    return facts.ok ? err(verifyFailed(req.track.id, problems)) : facts;
  }
  await deps.files.rename(paths.part, paths.processed);
  const receipt: MusicReceipt = {
    id: req.track.id,
    sourceSha256: req.track.source.sha256,
    gainDb: step.gainDb,
    ...facts.value,
  };
  await deps.files.writeText(paths.receipt, `${JSON.stringify(receipt, null, 2)}\n`);
  return ok({ path: paths.processed, receipt });
}

function verifyFailed(trackId: string, problems: readonly string[]): EngineError {
  return engineError(
    'MUSIC_VERIFY_FAILED',
    `The processed music track "${trackId}" failed its checks: ${problems.join('; ')}.`,
    'Run music:fetch again; if it fails again, report it with your ffmpeg version (ffmpeg -version).',
  );
}
