// Pinned runs reuse the approved analysis and person mask, so a render or encode change is
// measured without whisper or Vision noise. They are copied into the run's REELSMITH_HOME cache
// where analyze would have written them, and the plan points at that analysisId directly.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { AnalysisSchema, err, ok, type Analysis, type Result } from '@reelsmith/schema';

export const PINNED_FILES = ['person-mask.mkv', 'face-track.json'] as const;

/** The approved analysis, moved to this machine's clip path and work folder. */
export function pinAnalysis(
  analysis: Analysis,
  where: { clipPath: string; workDir: string },
): Analysis {
  const caseDir = join(where.workDir, analysis.id);
  return {
    ...analysis,
    media: { ...analysis.media, path: where.clipPath },
    stills: analysis.stills.map((still) => ({
      ...still,
      path: join(caseDir, 'stills', basename(still.path)),
    })),
  };
}

export interface SeedRequest {
  /** expected/<clip>.<style>/ with analysis.json and person-mask.mkv. */
  readonly expectedCase: string;
  readonly home: string;
  readonly clipPath: string;
}

async function readApproved(file: string): Promise<Result<Analysis, string>> {
  try {
    const parsed = AnalysisSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? ok(parsed.data) : err(`${file}: ${parsed.error.message}`);
  } catch (error) {
    return err(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function sameClip(clipPath: string, analysis: Analysis): Promise<boolean> {
  const bytes = await readFile(clipPath);
  return createHash('sha256').update(bytes).digest('hex') === analysis.media.sha256;
}

/** Copies the mask (required when the analysis says it is ready) and the optional face track. */
async function copyPinnedFiles(req: SeedRequest, analysis: Analysis, caseDir: string) {
  const mask = join(req.expectedCase, 'person-mask.mkv');
  if (analysis.masks.person === 'ready' && !existsSync(mask))
    return err(`${mask} is missing, but the approved analysis says the person mask is ready`);
  for (const name of PINNED_FILES) {
    const from = join(req.expectedCase, name);
    if (existsSync(from)) await copyFile(from, join(caseDir, name));
  }
  return ok(undefined);
}

/** Seeds `<home>/.work/<analysisId>/`; returns the analysisId to plan with. */
export async function seedPinnedCache(req: SeedRequest): Promise<Result<string, string>> {
  const approved = await readApproved(join(req.expectedCase, 'analysis.json'));
  if (!approved.ok) return approved;
  if (!(await sameClip(req.clipPath, approved.value)))
    return err(`${req.clipPath} is not the clip the approved analysis was made from (sha256)`);
  const workDir = join(req.home, '.work');
  const analysis = pinAnalysis(approved.value, { clipPath: req.clipPath, workDir });
  const caseDir = join(workDir, analysis.id);
  await mkdir(caseDir, { recursive: true });
  const copied = await copyPinnedFiles(req, analysis, caseDir);
  if (!copied.ok) return copied;
  const { size, mtimeMs } = await stat(req.clipPath);
  const stamp = { sizeBytes: size, mtimeMs };
  await writeFile(join(caseDir, 'analysis.json'), JSON.stringify({ analysis, stamp }, null, 2));
  return ok(analysis.id);
}
