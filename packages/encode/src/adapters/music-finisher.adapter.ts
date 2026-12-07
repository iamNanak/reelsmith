import {
  createNodeProcessRunner,
  findBinary,
  type AssetEntry,
  type AssetFinisher,
} from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { processMusicTrack } from '../application/install-music.js';
import { musicPaths } from '../application/music-paths.js';
import type { ToolDeps } from '../application/run-tool.js';
import { musicTrackIdOf } from '../domain/music-assets.js';
import { findMusicTrack, type MusicCatalog, type MusicTrack } from '../domain/music-catalog.js';
import { isMusicInstalled } from './folder-music-library.adapter.js';
import { createNodeMusicFiles } from './node-music-store.adapter.js';

/** ffmpeg, ffprobe and a runner: what the processing step needs. */
export type MusicTools = ToolDeps;

export interface MusicFinisherOptions {
  readonly catalog: MusicCatalog;
  /** Defaults to ffmpeg and ffprobe found by platform's findBinary, looked up on first use. */
  readonly tools?: () => Promise<Result<MusicTools, EngineError>>;
}

/** ffmpeg and ffprobe from PATH (and the usual Homebrew folders), or TOOL_MISSING. */
export async function findMusicTools(
  lookup: (name: string) => Promise<string | undefined> = (name) => findBinary(name),
): Promise<Result<MusicTools, EngineError>> {
  const [ffmpegPath, ffprobePath] = await Promise.all([lookup('ffmpeg'), lookup('ffprobe')]);
  if (ffmpegPath === undefined || ffprobePath === undefined) {
    return err(
      engineError(
        'TOOL_MISSING',
        'Music needs ffmpeg and ffprobe to cut and level the track.',
        'Install ffmpeg (macOS: brew install ffmpeg), then call install_assets again.',
      ),
    );
  }
  return ok({ runner: createNodeProcessRunner(), ffmpegPath, ffprobePath });
}

/**
 * The music kind's AssetFinisher: once the asset store has the original (sha256-checked), cut
 * and normalise it into `<music>/<id>.flac` with its receipt. A track counts as installed
 * when that file and receipt exist, made from today's original.
 */
export function createMusicFinisher(options: MusicFinisherOptions): AssetFinisher {
  const { catalog } = options;
  let tools: Promise<Result<MusicTools, EngineError>> | undefined;
  const trackOf = (entry: AssetEntry): Result<MusicTrack, EngineError> =>
    findMusicTrack(catalog, musicTrackIdOf(entry.id));
  return {
    isFinished: (entry, dir) => {
      const track = trackOf(entry);
      if (!track.ok) return Promise.resolve(false);
      const paths = musicPaths(dir, { track: track.value, processing: catalog.processing });
      return Promise.resolve(isMusicInstalled(paths, track.value));
    },
    finish: async (entry, ctx) => {
      const track = trackOf(entry);
      if (!track.ok) return track;
      tools ??= (options.tools ?? findMusicTools)();
      const found = await tools;
      if (!found.ok) {
        tools = undefined;
        return found;
      }
      const deps = { ...found.value, files: createNodeMusicFiles() };
      const req = { track: track.value, processing: catalog.processing, musicDir: ctx.dir };
      const signal = ctx.signal === undefined ? {} : { signal: ctx.signal };
      const done = await processMusicTrack(deps, { ...req, ...signal });
      return done.ok ? ok(undefined) : done;
    },
  };
}
