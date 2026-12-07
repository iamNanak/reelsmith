// In-memory reel media for unit tests and the mcp fake container: each path maps to canned
// facts, scene scores, frames and PCM. Unknown paths answer CLIP_NOT_FOUND, like the real ones.
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { SceneScore } from '../domain/cut-detect.js';
import type { ReelFacts } from '../domain/media-output.js';
import type { Pcm } from '../domain/tempo.js';
import type { GrayFrame } from '../domain/text-bands.js';
import type { CaptionLine, CaptionTextReader } from '../ports/caption-text.port.js';
import type {
  AudioDecoder,
  FrameSampler,
  ReelProbe,
  SceneScorer,
} from '../ports/reel-media.port.js';

export interface FakeReel {
  readonly facts: ReelFacts;
  readonly scores?: readonly SceneScore[];
  readonly frames?: readonly GrayFrame[];
  readonly pcm?: Pcm;
  /** Returned instead of the data above, to test failures. */
  readonly error?: EngineError;
}

export interface FakeReelMedia {
  readonly probe: ReelProbe;
  readonly scenes: SceneScorer;
  readonly frames: FrameSampler;
  readonly audio: AudioDecoder;
}

export function createFakeReelMedia(reels: Readonly<Record<string, FakeReel>>): FakeReelMedia {
  const find = (path: string): Result<FakeReel, EngineError> => {
    const reel = reels[path];
    if (reel === undefined) return err(engineError('CLIP_NOT_FOUND', `No file at ${path}.`));
    return reel.error === undefined ? ok(reel) : err(reel.error);
  };
  const answer = <T>(path: string, pick: (reel: FakeReel) => T) => {
    const reel = find(path);
    return Promise.resolve(reel.ok ? ok(pick(reel.value)) : reel);
  };
  return {
    probe: { probe: ({ path }) => answer(path, (reel) => reel.facts) },
    scenes: { score: ({ path }) => answer(path, (reel) => [...(reel.scores ?? [])]) },
    frames: { sample: ({ path }) => answer(path, (reel) => [...(reel.frames ?? [])]) },
    audio: {
      decode: ({ path, sampleRate }) =>
        answer(path, (reel) => reel.pcm ?? { samples: new Float32Array(0), sampleRate }),
    },
  };
}

/** An OCR reader that "reads" the same lines from every reel. */
export function createFakeCaptionText(lines: readonly CaptionLine[]): CaptionTextReader {
  return { read: () => Promise.resolve({ kind: 'read', lines }) };
}
