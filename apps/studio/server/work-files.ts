// Reads what the MCP server saved under REELSMITH_HOME, and decides which files may be served.
import { readFile } from 'node:fs/promises';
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
    allow: (path) => allowed.add(resolve(path)),
    isServable: (path) => allowed.has(resolve(path)) || isInside(path, home),
  };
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
