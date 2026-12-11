// Reads what the MCP server saved under REELSMITH_HOME, and decides which files may be served.
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';

/** Ids end up in file names; the MCP work store accepts the same characters. */
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

export interface WorkFiles {
  readonly home: string;
  /** `<home>/.work/<id>/analysis.json` → its `analysis`. */
  analysis(analysisId: string): Promise<unknown>;
  /** `<home>/.work/<analysisId>/plan-<hash>.json`. */
  plan(req: { analysisId: string; planId: string }): Promise<unknown>;
  /** `<home>/.work/<analysisId>/revisions.json`: the clip's revise history, if any. */
  revisions(analysisId: string): Promise<unknown>;
  /** `<home>/.work/<analysisId>/cut-notes.json`: why analyze suggested its cuts, if saved. */
  cutNotes(analysisId: string): Promise<unknown>;
  /**
   * The clip's B-roll research record (`<home>/.work/broll-research/rr-*.json`): the one named
   * when it belongs to the clip, else the clip's newest.
   */
  research(analysisId: string, researchId?: string): Promise<Record<string, unknown> | undefined>;
  /** Lets the player stream a file outside the home, e.g. the opened clip. */
  allow(path: string): void;
  isServable(path: string): boolean;
}

/** Same default as the MCP server: ~/Movies/Reelsmith on macOS, ~/Videos/Reelsmith elsewhere. */
export function defaultHome(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  const set = env['REELSMITH_HOME'];
  if (set !== undefined && set.trim() !== '') return resolve(set);
  return join(homedir(), platform === 'darwin' ? 'Movies' : 'Videos', 'Reelsmith');
}

export function isInside(path: string, dir: string): boolean {
  const full = resolve(path);
  const root = resolve(dir);
  return full === root || full.startsWith(root + sep);
}

export function createWorkFiles(home: string): WorkFiles {
  const workDir = join(home, '.work');
  const allowed = new Set<string>();
  return {
    home,
    analysis: async (id) => {
      const stored = (await readJsonFile(join(workDir, safe(id), 'analysis.json'))) as {
        analysis?: unknown;
      };
      return stored.analysis;
    },
    plan: ({ analysisId, planId }) => {
      const file = `plan-${safe(planId).replace(/^pl-/, '')}.json`;
      return readJsonFile(join(workDir, safe(analysisId), file));
    },
    revisions: (analysisId) => optionalJson(join(workDir, safe(analysisId), 'revisions.json')),
    cutNotes: (analysisId) => optionalJson(join(workDir, safe(analysisId), 'cut-notes.json')),
    research: (analysisId, researchId) =>
      findResearch(join(workDir, 'broll-research'), { analysisId: safe(analysisId), researchId }),
    allow: (path) => allowed.add(resolve(path)),
    isServable: (path) => allowed.has(resolve(path)) || isInside(path, home),
  };
}

const RESEARCH_FILE = /^rr-[0-9a-f]{12}\.json$/u;

async function findResearch(
  dir: string,
  want: { analysisId: string; researchId?: string | undefined },
) {
  const name = `${want.researchId ?? ''}.json`;
  if (RESEARCH_FILE.test(name)) {
    const named = (await optionalJson(join(dir, name)).catch(() => undefined)) as
      Record<string, unknown> | undefined;
    if (named?.['analysisId'] === want.analysisId) return named;
  }
  return newestResearch(dir, want.analysisId);
}

/** Records are named by a hash, so the clip's own are found by reading each one. */
async function newestResearch(dir: string, analysisId: string) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => RESEARCH_FILE.test(n));
  let best: { record: Record<string, unknown>; at: number } | undefined;
  for (const name of names) {
    const path = join(dir, name);
    const record = (await optionalJson(path).catch(() => undefined)) as
      Record<string, unknown> | undefined;
    if (record?.['analysisId'] !== analysisId) continue;
    const at = (await stat(path)).mtimeMs;
    if (best === undefined || at > best.at) best = { record, at };
  }
  return best?.record;
}

function safe(id: string): string {
  if (!SAFE_ID.test(id)) throw new BridgeError(400, `Not a valid id: "${id}"`);
  return id;
}

async function optionalJson(path: string): Promise<unknown> {
  try {
    return await readJsonFile(path);
  } catch (error) {
    if (error instanceof BridgeError && error.status === 404) return undefined;
    throw error;
  }
}

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    throw new BridgeError(404, `Nothing saved at ${path}`);
  }
}

/** An expected failure that becomes an HTTP status, not a crash. */
export class BridgeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
