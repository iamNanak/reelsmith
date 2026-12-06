// The golden manifest: which clips exist and what each one is for.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
});

export const ManifestSchema = z.strictObject({
  $comment: z.string().optional(),
  clips: z.array(GoldenClipSchema),
});

export type GoldenClip = z.infer<typeof GoldenClipSchema>;

export const goldenDir = import.meta.dirname;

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
