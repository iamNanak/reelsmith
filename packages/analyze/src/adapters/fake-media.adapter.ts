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
}

function notFound(path: string): Result<never, EngineError> {
  return err(engineError('CLIP_NOT_FOUND', `No clip at ${path}.`));
}

/** In-memory media tools for tests and the mcp fake container. Clips are keyed by path. */
export function createFakeMedia(clips: Readonly<Record<string, FakeClip>>): FakeMedia {
  const written = new Set<string>();
  const find = (path: string) => clips[path];
  return {
    written,
    probe: {
      probe: ({ path }) => {
        const clip = find(path);
        return Promise.resolve(clip === undefined ? notFound(path) : ok(clip.facts));
      },
    },
    inspector: {
      inspect: ({ path }) => {
        const clip = find(path);
        return Promise.resolve(clip === undefined ? notFound(path) : ok(clip.file));
      },
    },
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
