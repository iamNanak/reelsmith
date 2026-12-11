import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { creditsText } from '../domain/broll-credits.js';
import { placeWindows, type Placement } from '../domain/broll-placement.js';
import type { ResearchRecord } from '../domain/broll-research.js';
import { joinPath } from '../domain/resolve-user-path.js';
import type { Job } from '../domain/job.js';
import type { BrollResearchKit } from '../ports/broll-research.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { firstOutput } from './finished-render.js';

export interface PlaceDeps {
  readonly kit: BrollResearchKit;
  readonly work: WorkStore;
  readonly queue: { get(jobId: string): Promise<Job | undefined> };
}

/** The passed, downloaded windows as add_visual commands for revise. */
export async function placeResearch(
  deps: PlaceDeps,
  researchId: string,
): Promise<Result<{ record: ResearchRecord; placement: Placement }, EngineError>> {
  const loaded = await deps.kit.store.load(researchId);
  if (!loaded.ok) return loaded;
  const placement = placeWindows(loaded.value);
  if (placement.placed.length === 0)
    return err(
      engineError(
        'BROLL_NOTHING_TO_PLACE',
        placement.missing.length > 0
          ? `Windows ${placement.missing.join(', ')} passed QC but are not downloaded yet.`
          : 'No window has passed QC yet.',
        placement.missing.length > 0
          ? 'Call plan_broll_download with kind "sections", get the user\'s yes, then download_broll.'
          : 'Run check_broll_window (with eyes) until windows pass.',
      ),
    );
  return ok({ record: loaded.value, placement });
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '') || 'reel'
  );
}

async function creditsPath(
  deps: PlaceDeps,
  req: { jobId?: string | undefined; outDir?: string | undefined; topic: string },
): Promise<Result<string, EngineError>> {
  if (req.jobId !== undefined) {
    const job = await deps.queue.get(req.jobId);
    const first = firstOutput(job, { jobId: req.jobId, tool: 'write_broll_credits' });
    if (!first.ok) return first;
    return ok(`${first.value.outputPath.replace(/\.[^./\\]+$/u, '')} credits.txt`);
  }
  if (req.outDir !== undefined) return ok(joinPath(req.outDir, `${slug(req.topic)} credits.txt`));
  return err(
    engineError(
      'BROLL_CREDITS_WHERE',
      'Say where the credits go.',
      'Pass the render jobId (credits sit next to the reel) or outDir.',
    ),
  );
}

/** The credits file next to the render (or in outDir): creators, URLs, moments, permission. */
export async function writeCredits(
  deps: PlaceDeps,
  req: {
    researchId: string;
    jobId?: string | undefined;
    outDir?: string | undefined;
    windows?: readonly string[] | undefined;
  },
): Promise<Result<{ path: string; text: string }, EngineError>> {
  const loaded = await deps.kit.store.load(req.researchId);
  if (!loaded.ok) return loaded;
  const path = await creditsPath(deps, { ...req, topic: loaded.value.topic });
  if (!path.ok) return path;
  const text = creditsText(loaded.value, req.windows);
  const written = await deps.work.writeReelText(path.value, text);
  return written.ok ? ok({ path: path.value, text }) : written;
}
