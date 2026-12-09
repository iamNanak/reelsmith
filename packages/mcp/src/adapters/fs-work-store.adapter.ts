import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { nextFreeName } from '@reelsmith/platform';
import {
  AnalysisSchema,
  EditPlanSchema,
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { z } from 'zod';
import { takenReelNames } from '../domain/naming.js';
import { isInside, normalizePath } from '../domain/resolve-user-path.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';
import { createFsWorkExtras } from './fs-work-extras.js';

/** Analysis ids and plan ids end up in file names, so only safe characters are accepted. */
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Layout under REELSMITH_HOME:
 *   <home>/<name>.mp4                         finished reels
 *   <home>/.work/<analysisId>/analysis.json   { analysis, stamp }
 *   <home>/.work/<analysisId>/plan-<hash>.json
 *   styles and edit histories: see fs-work-extras.ts
 */
export function createFsWorkStore(home: string): WorkStore {
  const reelsDir = normalizePath(home);
  const workDir = join(reelsDir, '.work');
  const analysisFile = (id: string): string => join(workDir, id, 'analysis.json');
  return {
    workDir,
    reelsDir,
    saveAnalysis: (stored) =>
      writeFileAtomic(analysisFile(stored.analysis.id), JSON.stringify(stored, null, 2)),
    loadAnalysis: async (id) => {
      const raw = SAFE_ID.test(id) ? await readJson(analysisFile(id)) : undefined;
      const parsed = StoredSchema.safeParse(raw);
      return parsed.success ? ok(parsed.data) : err(analysisNotFound(id));
    },
    savePlan: async ({ analysisId, planId, plan }) => {
      await writeFileAtomic(
        join(workDir, analysisId, planFileName(planId)),
        JSON.stringify(plan, null, 2),
      );
    },
    loadPlan: (planId) => loadPlan(workDir, planId),
    freeReelPath: async (fileName) => {
      const free = nextFreeName(fileName, takenReelNames(await listNames(reelsDir)));
      return join(reelsDir, free);
    },
    writeReelText: async (path, text) => {
      if (!isInside(normalizePath(path), reelsDir)) {
        return err(outsideHome(path));
      }
      await writeFileAtomic(path, text);
      return ok(undefined);
    },
    removeFile: async (path) => {
      if (isInside(normalizePath(path), reelsDir)) {
        await rm(path, { force: true });
      }
    },
    ...createFsWorkExtras({ reelsDir, workDir }),
  };
}

const StoredSchema = z.object({
  analysis: AnalysisSchema,
  stamp: z.object({ sizeBytes: z.number().int().nonnegative(), mtimeMs: z.number() }),
});

function planFileName(planId: string): string {
  return `plan-${planId.replace(/^pl-/, '')}.json`;
}

async function loadPlan(workDir: string, planId: string): Promise<Result<EditPlan, EngineError>> {
  if (!SAFE_ID.test(planId)) {
    return err(planNotFound(planId));
  }
  for (const dir of await listNames(workDir)) {
    const raw = await readJson(join(workDir, dir, planFileName(planId)));
    const parsed = EditPlanSchema.safeParse(raw);
    if (parsed.success) {
      return ok(parsed.data);
    }
  }
  return err(planNotFound(planId));
}

async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

function analysisNotFound(id: string): EngineError {
  return engineError(
    'ANALYSIS_NOT_FOUND',
    `There is no analysis "${id}" on this machine.`,
    'Run analyze on the clip again and use the analysisId it returns.',
  );
}

function planNotFound(planId: string): EngineError {
  return engineError(
    'PLAN_NOT_FOUND',
    `There is no saved plan "${planId}".`,
    'Call plan_edit with the plan first and use the planId it returns.',
  );
}

function outsideHome(path: string): EngineError {
  return engineError(
    'PATH_OUTSIDE_HOME',
    `"${path}" is outside the Reelsmith folder, so nothing was written.`,
    'Reelsmith only writes inside REELSMITH_HOME.',
  );
}
