import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { ownedRange, planChunks, type ChunkWindow } from '../domain/chunks.js';
import { isLongSource } from '../domain/media-info.js';
import type { PartStore } from '../ports/parts.port.js';
import type { ShotDetector } from '../ports/shots.port.js';

type ProgressFn = (p: { stage: string; percent: number }) => void;

export interface DetectShotsInput {
  readonly detector: ShotDetector;
  readonly parts?: PartStore;
  readonly input: string;
  readonly dir: string;
  readonly durationMs: number;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

interface WindowCuts {
  readonly window: { readonly startMs: number; readonly endMs: number };
  readonly changesMs: readonly number[];
}

const partPath = (dir: string, index: number): string =>
  `${dir}/shot-chunks/chunk-${String(index).padStart(2, '0')}.json`;

function readWindowCuts(raw: unknown, window: ChunkWindow): readonly number[] | undefined {
  const saved = raw as Partial<WindowCuts> | undefined;
  const same =
    saved?.window?.startMs === window.startMs &&
    saved.window.endMs === window.endMs &&
    Array.isArray(saved.changesMs);
  return same ? saved.changesMs : undefined;
}

/**
 * Hard cuts of the whole source. A long one is scanned in the same overlapping windows as its
 * audio, each saved as it finishes (a stopped scan resumes), and each window speaks only for
 * its own seam-to-seam part, so a cut in an overlap is counted once.
 */
export async function detectShots(input: DetectShotsInput): Promise<Result<number[], EngineError>> {
  const signal = input.signal === undefined ? {} : { signal: input.signal };
  if (!isLongSource(input.durationMs))
    return input.detector.detect({ input: input.input, ...signal });
  const windows = planChunks(input.durationMs);
  const cuts: number[] = [];
  for (const window of windows) {
    if (input.signal?.aborted === true)
      return err(engineError('ABORTED', 'Shot scan was cancelled.'));
    input.onProgress?.({
      stage: `shots ${String(window.index + 1)}/${String(windows.length)}`,
      percent: 10 + (80 * window.index) / windows.length,
    });
    const found = await windowCuts(input, window);
    if (!found.ok) return found;
    const owned = ownedRange(windows, window.index);
    cuts.push(...found.value.filter((at) => at >= owned.startMs && at < owned.endMs));
  }
  return ok(cuts);
}

async function windowCuts(
  input: DetectShotsInput,
  window: ChunkWindow,
): Promise<Result<readonly number[], EngineError>> {
  const path = partPath(input.dir, window.index);
  const saved = readWindowCuts(await input.parts?.read(path), window);
  if (saved !== undefined) return ok(saved);
  const range = { startMs: window.startMs, endMs: window.endMs };
  const found = await input.detector.detect({
    input: input.input,
    range,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  if (!found.ok) return found;
  const record: WindowCuts = { window: range, changesMs: found.value };
  await input.parts?.write(path, record);
  return found;
}
