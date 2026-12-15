import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  engineError,
  err,
  ok,
  StyleProfileSchema,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { z } from 'zod';
import type { BrandTerm } from '../domain/brand-terms.js';
import { BROLL_PLAN_ID, type StoredBrollPlan } from '../domain/broll-plan-record.js';
import { takenReelNames, withCopyNumber } from '../domain/naming.js';
import type { LearnedStyleResult } from '../ports/style-learner.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';
import { createFsAnalysisExtras } from './fs-analysis-extras.js';

/** Profile ids and analysis ids end up in file names, so only safe characters are accepted. */
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

const IssueSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  path: z.string(),
  message: z.string(),
  hint: z.string().optional(),
});

const LearnedSchema = z.object({
  profile: StyleProfileSchema,
  warnings: z.array(IssueSchema),
  reels: z.array(
    z.object({
      path: z.string(),
      durationMs: z.number(),
      cuts: z.number(),
      cutsPerMinute: z.number(),
      captionFrames: z.number(),
      bpm: z.number().optional(),
    }),
  ),
});

const RevisionLogSchema = z.object({
  version: z.literal(1),
  entries: z.array(z.object({ planId: z.string(), description: z.string() })).min(1),
  cursor: z.number().int().nonnegative(),
});

const BrandVocabularySchema = z.object({
  version: z.literal(1),
  terms: z.array(
    z.object({ term: z.string().min(1), soundsLike: z.array(z.string().min(1)).optional() }),
  ),
});

type Extras = Pick<
  WorkStore,
  | 'freeReelPaths'
  | 'saveStyleProfile'
  | 'loadStyleProfile'
  | 'listStyleProfileIds'
  | 'loadRevisions'
  | 'saveRevisions'
  | 'loadBrandTerms'
  | 'saveBrandTerms'
  | 'saveBrollPlan'
  | 'loadBrollPlan'
  | 'loadCutNotes'
  | 'loadFaceTrack'
  | 'loadBurnedCaptions'
  | 'saveBurnedCaptions'
>;

/** Enough of a saved B-roll plan to trust its shape; the director wrote the rest. */
const BrollPlanSchema = z.looseObject({
  version: z.literal(1),
  id: z.string().regex(BROLL_PLAN_ID),
  analysisId: z.string(),
  beats: z.array(z.looseObject({ id: z.string(), treatment: z.string() })),
});

async function loadBrollPlan(
  dir: string,
  id: string,
): Promise<Result<StoredBrollPlan, EngineError>> {
  const raw = BROLL_PLAN_ID.test(id) ? await readJson(join(dir, `${id}.json`)) : undefined;
  if (BrollPlanSchema.safeParse(raw).success) return ok(raw as StoredBrollPlan);
  return err(
    engineError(
      'BROLL_PLAN_NOT_FOUND',
      `There is no saved B-roll plan "${id}".`,
      'Call plan_broll first and use the planBrollId it returns.',
    ),
  );
}

/**
 * The parts of the work store added in Phase 2:
 *   <home>/.work/styles/<profileId>.json        { profile, warnings, reels } from clone_style
 *   <home>/.work/<analysisId>/revisions.json    the clip's revise / undo / redo history
 *   <home>/.work/brand-vocabulary.json          { version, terms } from brand_vocabulary
 *   <home>/.work/broll-plans/<bp-id>.json       plan_broll's director plan, for source_broll
 *   cut notes, the face track and burned-in captions: see fs-analysis-extras.ts
 */
export function createFsWorkExtras(dirs: { reelsDir: string; workDir: string }): Extras {
  const stylesDir = join(dirs.workDir, 'styles');
  const brollDir = join(dirs.workDir, 'broll-plans');
  const revisionsFile = (id: string): string => join(dirs.workDir, id, 'revisions.json');
  const brandFile = join(dirs.workDir, 'brand-vocabulary.json');
  return {
    freeReelPaths: (names) => freeGroup(dirs.reelsDir, names),
    saveStyleProfile: (learned) =>
      writeFileAtomic(
        join(stylesDir, `${learned.profile.id}.json`),
        JSON.stringify(learned, null, 2),
      ),
    loadStyleProfile: (id) => loadProfile(stylesDir, id),
    listStyleProfileIds: async () =>
      (await listNames(stylesDir))
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .sort(),
    loadRevisions: async (id) => {
      const raw = SAFE_ID.test(id) ? await readJson(revisionsFile(id)) : undefined;
      const parsed = RevisionLogSchema.safeParse(raw);
      return parsed.success && parsed.data.cursor < parsed.data.entries.length
        ? parsed.data
        : undefined;
    },
    saveRevisions: (id, log) => writeFileAtomic(revisionsFile(id), JSON.stringify(log, null, 2)),
    loadBrandTerms: async () => {
      const parsed = BrandVocabularySchema.safeParse(await readJson(brandFile));
      return parsed.success ? parsed.data.terms.map(brandTerm) : [];
    },
    saveBrandTerms: (terms) =>
      writeFileAtomic(brandFile, JSON.stringify({ version: 1, terms }, null, 2)),
    saveBrollPlan: (plan) =>
      writeFileAtomic(join(brollDir, `${plan.id}.json`), JSON.stringify(plan, null, 2)),
    loadBrollPlan: (id) => loadBrollPlan(brollDir, id),
    ...createFsAnalysisExtras(dirs.workDir),
  };
}

function brandTerm(raw: { term: string; soundsLike?: string[] | undefined }): BrandTerm {
  return raw.soundsLike === undefined
    ? { term: raw.term }
    : { term: raw.term, soundsLike: raw.soundsLike };
}

async function loadProfile(
  stylesDir: string,
  id: string,
): Promise<Result<LearnedStyleResult, EngineError>> {
  const raw = SAFE_ID.test(id) ? await readJson(join(stylesDir, `${id}.json`)) : undefined;
  const parsed = LearnedSchema.safeParse(raw);
  if (parsed.success) {
    return ok(parsed.data as LearnedStyleResult);
  }
  return err(
    engineError(
      'STYLE_PROFILE_NOT_FOUND',
      `There is no saved style profile "${id}".`,
      'Call clone_style with 3–5 of the creator’s reels first, or call list_assets to see saved profiles.',
    ),
  );
}

/** The first copy number at which every name (its `.part` and share copy too) is free. */
async function freeGroup(reelsDir: string, names: readonly string[]): Promise<string[]> {
  const taken = takenReelNames(await listNames(reelsDir));
  for (let copy = 1; ; copy++) {
    const candidates = names.map((name) => withCopyNumber(name, copy));
    if (candidates.every((name) => !taken.has(name))) {
      return candidates.map((name) => join(reelsDir, name));
    }
  }
}

async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}
