import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ProbeFacts } from '../domain/probe.js';
import type {
  AudioExtractor,
  FileFacts,
  FileInspector,
  MediaProbe,
  StillExtractor,
} from '../ports/media.port.js';

export interface FakeClip {
  readonly facts: ProbeFacts;
  readonly file: FileFacts;
}

export interface FakeMedia {
  readonly probe: MediaProbe;
  readonly inspector: FileInspector;
  readonly audio: AudioExtractor;
  readonly stills: StillExtractor;
  /** Paths the fake audio extractor "wrote". */
  readonly written: ReadonlySet<string>;
  /** Other files that "exist" for `inspector.exists`, e.g. a mask a test's masker wrote. */
  readonly files: Set<string>;
}

function notFound(path: string): Result<never, EngineError> {
  return err(engineError('CLIP_NOT_FOUND', `No clip at ${path}.`));
}

interface InspectorWorld {
  readonly clips: Readonly<Record<string, FakeClip>>;
  /** Paths that exist besides the clips. */
  readonly others: readonly ReadonlySet<string>[];
}

function fakeInspector({ clips, others }: InspectorWorld): FileInspector {
  return {
    inspect: ({ path }) => {
      const clip = clips[path];
      return Promise.resolve(clip === undefined ? notFound(path) : ok(clip.file));
    },
    exists: ({ path }) =>
      Promise.resolve(clips[path] !== undefined || others.some((set) => set.has(path))),
  };
}

/**
 * In-memory media tools for tests and the mcp fake container. Clips are keyed by path;
 * `files` (shared when passed) are other paths that exist, e.g. masks a fake masker wrote.
 */
export function createFakeMedia(
  clips: Readonly<Record<string, FakeClip>>,
  files = new Set<string>(),
): FakeMedia {
  const written = new Set<string>();
  const find = (path: string) => clips[path];
  return {
    written,
    files,
    probe: {
      probe: ({ path }) => {
        const clip = find(path);
        return Promise.resolve(clip === undefined ? notFound(path) : ok(clip.facts));
      },
    },
    inspector: fakeInspector({ clips, others: [written, files] }),
    audio: {
      extract: ({ input, output }) => {
        if (find(input) === undefined) {
          return Promise.resolve(notFound(input));
        }
        written.add(output);
        return Promise.resolve(ok(undefined));
      },
    },
    stills: {
      extract: ({ input, atMs, outDir }) =>
        Promise.resolve(
          find(input) === undefined
            ? notFound(input)
            : ok(atMs.map((at) => ({ atMs: at, path: `${outDir}/still-${String(at)}.jpg` }))),
        ),
    },
  };
}
