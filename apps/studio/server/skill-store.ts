// The skill store: copies a bundled agent skill into an agent's skills folder, and removes only
// the copies it made (each carries a marker file).
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { BridgeError } from './work-files.js';

export const AGENTS = {
  claude: { label: 'Claude Code', dir: ['.claude', 'skills'] },
  codex: { label: 'Codex', dir: ['.codex', 'skills'] },
  opencode: { label: 'OpenCode', dir: ['.config', 'opencode', 'skills'] },
} as const;

export type AgentId = keyof typeof AGENTS;
export type SkillStatus = 'installed' | 'absent' | 'taken';

export interface CatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly license: string;
  readonly source: string;
  /** Repo-relative folder holding SKILL.md. */
  readonly dir: string;
}

export interface SkillView extends Omit<CatalogEntry, 'dir'> {
  readonly status: Record<AgentId, SkillStatus>;
}

export interface SkillStoreDeps {
  readonly repoRoot: string;
  /** The user's home folder; agent skill folders live under it. */
  readonly home: string;
  readonly now?: () => Date;
}

export const MARKER = '.reelsmith-store.json';
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const SKIP = new Set(['__pycache__', '.DS_Store', 'history.jsonl']);

export function isAgent(value: unknown): value is AgentId {
  return typeof value === 'string' && Object.hasOwn(AGENTS, value);
}

export function agentSkillsDir(home: string, agent: AgentId): string {
  return join(home, ...AGENTS[agent].dir);
}

/** Keeps only well-formed entries whose folder stays inside the repo. */
export function parseCatalog(raw: unknown, repoRoot: string): CatalogEntry[] {
  const skills = (raw as { skills?: unknown } | null)?.skills;
  if (!Array.isArray(skills)) return [];
  return skills.filter((s): s is CatalogEntry => isEntry(s) && insideRepo(repoRoot, s.dir));
}

function isEntry(s: unknown): s is CatalogEntry {
  if (typeof s !== 'object' || s === null) return false;
  const e = s as Record<string, unknown>;
  const text = ['name', 'blurb', 'license', 'source', 'dir'].every((k) => typeof e[k] === 'string');
  return text && typeof e['id'] === 'string' && SAFE_ID.test(e['id']);
}

function insideRepo(repoRoot: string, dir: string): boolean {
  const rel = relative(repoRoot, resolve(repoRoot, dir));
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function statusAt(target: string): Promise<SkillStatus> {
  if (!(await exists(target))) return 'absent';
  return (await exists(join(target, MARKER))) ? 'installed' : 'taken';
}

interface Ctx {
  readonly deps: SkillStoreDeps;
  readonly catalog: () => Promise<CatalogEntry[]>;
  readonly target: (id: string, agent: AgentId) => string;
}

async function find(ctx: Ctx, id: string): Promise<CatalogEntry> {
  const entry = (await ctx.catalog()).find((e) => e.id === id);
  if (entry === undefined) throw new BridgeError(400, `No skill "${id}" in the store`);
  return entry;
}

async function list(ctx: Ctx): Promise<SkillView[]> {
  const ids = Object.keys(AGENTS) as AgentId[];
  return Promise.all(
    (await ctx.catalog()).map(async (full) => {
      const { id, name, blurb, license, source } = full;
      const entry = { id, name, blurb, license, source };
      const pairs = await Promise.all(
        ids.map(async (a) => [a, await statusAt(ctx.target(entry.id, a))] as const),
      );
      return { ...entry, status: Object.fromEntries(pairs) as Record<AgentId, SkillStatus> };
    }),
  );
}

async function add(ctx: Ctx, req: { id: string; agent: AgentId }): Promise<SkillStatus> {
  const entry = await find(ctx, req.id);
  const dest = ctx.target(req.id, req.agent);
  const now = await statusAt(dest);
  if (now === 'taken') throw takenError(req.agent);
  if (now === 'installed') return now;
  await mkdir(agentSkillsDir(ctx.deps.home, req.agent), { recursive: true });
  const from = resolve(ctx.deps.repoRoot, entry.dir);
  await cp(from, dest, { recursive: true, filter: (src) => !SKIP.has(basename(src)) });
  const installedAt = (ctx.deps.now?.() ?? new Date()).toISOString();
  await writeFile(join(dest, MARKER), `${JSON.stringify({ id: req.id, installedAt })}\n`);
  return 'installed';
}

async function remove(ctx: Ctx, req: { id: string; agent: AgentId }): Promise<SkillStatus> {
  await find(ctx, req.id);
  const dest = ctx.target(req.id, req.agent);
  const now = await statusAt(dest);
  if (now === 'taken') throw takenError(req.agent);
  if (now === 'installed') await rm(dest, { recursive: true, force: true });
  return 'absent';
}

export function createSkillStore(deps: SkillStoreDeps) {
  const catalogPath = join(deps.repoRoot, 'skill-store', 'catalog.json');
  const ctx: Ctx = {
    deps,
    catalog: async () =>
      parseCatalog(JSON.parse(await readFile(catalogPath, 'utf8')), deps.repoRoot),
    target: (id, agent) => join(agentSkillsDir(deps.home, agent), id),
  };
  return {
    list: () => list(ctx),
    add: (id: string, agent: AgentId) => add(ctx, { id, agent }),
    remove: (id: string, agent: AgentId) => remove(ctx, { id, agent }),
  };
}

export type SkillStore = ReturnType<typeof createSkillStore>;

function basename(path: string): string {
  return path.split(/[\\/]/u).pop() ?? '';
}

function takenError(agent: AgentId): BridgeError {
  return new BridgeError(
    409,
    `${AGENTS[agent].label} already has its own skill with this name; the store leaves it alone`,
  );
}
