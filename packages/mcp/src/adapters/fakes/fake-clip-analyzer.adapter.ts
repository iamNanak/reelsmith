import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AnalysisSchema, engineError, err, ok, type Analysis } from '@reelsmith/schema';
import type { ClipAnalyzer } from '../../ports/clip-analyzer.port.js';
import type { Clock } from '../../ports/clock.port.js';
import type { FileInspector } from '../../ports/work-store.port.js';

export interface FakeAnalyzerOptions {
  /** docs/examples/billboard-analysis.json */
  readonly examplePath: string;
  readonly files: FileInspector;
  readonly clock: Clock;
  /** Pause per simulated stage; 0 in most tests. */
  readonly stepMs?: number;
}

const STAGES = ['probe', 'transcribe', 'cuts', 'stills', 'masks'] as const;

/**
 * Returns the example analysis for any clip, rewritten to that clip's real path, size and
 * content hash (so freshness checks behave as with the real analyzer). The id comes from the
 * content hash, so the same file always gets the same analysisId.
 */
export function createFakeClipAnalyzer(options: FakeAnalyzerOptions): ClipAnalyzer {
  return {
    analyze: async (req) => {
      for (const [i, stage] of STAGES.entries()) {
        req.onProgress?.({ stage, percent: (i / STAGES.length) * 100 });
        await options.clock.delay(options.stepMs ?? 0, req.signal);
        if (req.signal?.aborted === true) {
          return err(engineError('ABORTED', 'Analysis was cancelled.'));
        }
      }
      const facts = await options.files.inspect(req.path);
      if (!facts.ok) {
        return facts;
      }
      const example = AnalysisSchema.parse(JSON.parse(await readFile(options.examplePath, 'utf8')));
      const sha256 = await options.files.sha256(req.path);
      return ok(
        rewrite(example, {
          path: req.path,
          sha256,
          sizeBytes: facts.value.sizeBytes,
          workDir: req.workDir,
        }),
      );
    },
  };
}

function rewrite(
  example: Analysis,
  clip: { path: string; sha256: string; sizeBytes: number; workDir: string },
): Analysis {
  const id = `an-${clip.sha256.slice(0, 12)}`;
  return {
    ...example,
    id,
    media: {
      ...example.media,
      // The real analyzer always sets the frame grid (0003); the example predates it.
      frameRate: example.media.frameRate ?? { num: Math.round(example.media.fps), den: 1 },
      path: clip.path,
      sha256: clip.sha256,
      sizeBytes: Math.max(1, clip.sizeBytes),
    },
    stills: example.stills.map((still, i) => ({
      ...still,
      path: join(clip.workDir, id, `still-${String(i + 1)}.jpg`),
    })),
  };
}
