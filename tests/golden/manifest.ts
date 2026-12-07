// The golden manifest: which clips exist and what each one is for.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

export const GoldenClipSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  file: z.string().regex(/^[a-z0-9-]+\/clip\.[a-z0-9]+$/),
  category: z.string().min(1),
  durationMs: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  hasAudio: z.boolean(),
  language: z.string().min(2).nullable(),
  source: z.string().min(1),
  author: z.string().min(1),
  /** Clips are test data and never bundled, so any licence that allows local testing is fine. */
  license: z.string().min(1),
  notes: z.string(),
  /**
   * True when the licence lets us re-share the file. Those clips are published as assets of
   * the GitHub release `golden-clips-v1`; the others must be downloaded from `source`.
   */
  redistributable: z.boolean(),
  /** sha256 of the file, so a downloaded copy can be checked. Required when redistributable. */
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

export const ManifestSchema = z.strictObject({
  $comment: z.string().optional(),
  clips: z.array(GoldenClipSchema),
});

export type GoldenClip = z.infer<typeof GoldenClipSchema>;

/** tests/golden, found from the repo root so it is right in compiled dist/ copies too. */
function findGoldenDir(from: string): string {
  let dir = from;
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const parent = dirname(dir);
    if (parent === dir) return from;
    dir = parent;
  }
  return join(dir, 'tests', 'golden');
}

export const goldenDir = findGoldenDir(import.meta.dirname);

export function readManifest(): z.infer<typeof ManifestSchema> {
  return ManifestSchema.parse(JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8')));
}

export function clipPath(clip: GoldenClip): string {
  return join(goldenDir, 'clips', clip.file);
}

/** Set REELSMITH_GOLDEN_REQUIRE=1 to fail, instead of skip, when a clip file is missing. */
export function clipsRequired(): boolean {
  return process.env.REELSMITH_GOLDEN_REQUIRE === '1';
}
