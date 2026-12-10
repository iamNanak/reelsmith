import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, FaceTrackSchema, ok, type FaceTrack } from '@reelsmith/schema';
import type { ProcessRunner } from '@reelsmith/platform';
import { FACE_TRACK_FILE } from '../domain/face-track.js';
import { sceneDetectArgs } from '../domain/shot-args.js';
import { parseSceneChanges, SHOTS_FILE, ShotsFileSchema, type ShotsFile } from '../domain/shots.js';
import type { ShotDetector, ShotStore } from '../ports/shots.port.js';
import { FFMPEG_INSTALL, isFile, toolError } from './tool-error.js';

/** Hard cuts from one ffmpeg scdet pass over a 320 px copy of the clip. */
export function createFfmpegShotDetector(deps: {
  runner: ProcessRunner;
  ffmpeg?: string;
}): ShotDetector {
  const ffmpeg = deps.ffmpeg ?? 'ffmpeg';
  return {
    async detect({ input, range, signal }) {
      if (!(await isFile(input))) {
        return err(engineError('CLIP_NOT_FOUND', `No file at ${input}.`, 'Check the path.'));
      }
      const run = await deps.runner.run(
        { file: ffmpeg, args: sceneDetectArgs(input, range === undefined ? {} : { range }) },
        signal ? { signal } : {},
      );
      if (!run.ok) {
        return err(
          toolError(run.error, {
            tool: 'ffmpeg',
            install: FFMPEG_INSTALL,
            exitCode: 'INPUT_CORRUPT',
            exitMessage: 'ffmpeg could not find the shots.',
          }),
        );
      }
      const offset = range?.startMs ?? 0;
      const changes = parseSceneChanges(new TextDecoder().decode(run.value.stdout));
      return ok(changes.map((at) => at + offset));
    },
  };
}

export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** shots.json (written atomically) and face-track.json in the analysis folder. */
export function createFsShotStore(): ShotStore {
  return {
    async load(dir) {
      const parsed = ShotsFileSchema.safeParse(await readJson(join(dir, SHOTS_FILE)));
      return parsed.success ? parsed.data : undefined;
    },
    async save(dir: string, file: ShotsFile) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, SHOTS_FILE);
      const temp = `${path}.${String(process.pid)}.tmp`;
      await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`);
      await rename(temp, path);
    },
    async loadFaceTrack(dir): Promise<FaceTrack | undefined> {
      const parsed = FaceTrackSchema.safeParse(await readJson(join(dir, FACE_TRACK_FILE)));
      return parsed.success ? parsed.data : undefined;
    },
  };
}

/** Fixed cut times, for tests and the mcp fake container. */
export function createFakeShotDetector(changesMs: readonly number[] = []): ShotDetector {
  return {
    detect: ({ signal }) =>
      Promise.resolve(
        signal?.aborted === true
          ? err(engineError('ABORTED', 'Analysis was cancelled.'))
          : ok([...changesMs]),
      ),
  };
}

/** shots.json and face tracks kept in memory, keyed by folder. */
export function createMemoryShotStore(
  faces: Readonly<Record<string, FaceTrack>> = {},
): ShotStore & { readonly saved: Map<string, ShotsFile> } {
  const saved = new Map<string, ShotsFile>();
  return {
    saved,
    load: (dir) => Promise.resolve(saved.get(dir)),
    save: (dir, file) => {
      saved.set(dir, structuredClone(file));
      return Promise.resolve();
    },
    loadFaceTrack: (dir) => Promise.resolve(faces[dir]),
  };
}
