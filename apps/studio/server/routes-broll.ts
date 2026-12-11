// B-roll routes: the director (plan → source → place → check), quick picture search, the
// user's own B-roll folder, and the pictures each tool sends back as data URLs.
import { readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import type { BridgeDeps } from './routes-plan.js';
import { outcomeBody, type ToolOutcome } from './tool-port.js';

const PICTURE = /\.(jpe?g|png|webp|heic)$/iu;
const VIDEO = /\.(mp4|mov|m4v)$/iu;
const MAX_FOLDER_FILES = 200;

/** A tool answer plus its pictures, each with the label the tool gave it. */
export function withImages(outcome: ToolOutcome): Record<string, unknown> {
  const images = outcome.images.map((img) => ({
    src: `data:${img.mimeType};base64,${img.data}`,
    label: img.label ?? '',
  }));
  return { ...outcomeBody(outcome), images };
}

async function planBroll(deps: BridgeDeps, { body }: RouteContext) {
  const args = {
    analysisId: requireString(body, 'analysisId'),
    ...pick(body, ['planId', 'cadence', 'routes']),
  };
  return outcomeBody(await deps.tools.call('plan_broll', args));
}

async function sourceBroll(deps: BridgeDeps, { body, signal }: RouteContext) {
  const args = {
    planBrollId: requireString(body, 'planBrollId'),
    ...pick(body, ['approve', 'perBeat']),
  };
  return withImages(await deps.tools.call('source_broll', args, signal));
}

async function getBroll(deps: BridgeDeps, { body, signal }: RouteContext) {
  const args = pick(body, ['picks', 'planId', 'analysisId']);
  return outcomeBody(await deps.tools.call('get_broll', args, signal));
}

async function findBroll(deps: BridgeDeps, { body, signal }: RouteContext) {
  const args = {
    analysisId: requireString(body, 'analysisId'),
    ...pick(body, ['planId', 'searches', 'perMoment', 'max']),
  };
  return withImages(await deps.tools.call('find_broll', args, signal));
}

async function checkBroll(deps: BridgeDeps, { body }: RouteContext) {
  const args = { planId: requireString(body, 'planId'), ...pick(body, ['jobId', 'frames']) };
  return withImages(await deps.tools.call('check_broll', args));
}

/** find_footage for the panel: shots per video, thumbnails served from the footage cache. */
async function footage(deps: BridgeDeps, { body, signal }: RouteContext) {
  const args = { ...pick(body, ['file', 'lengthMs']), previews: 0 };
  const answer = outcomeBody(await deps.tools.call('find_footage', args, signal));
  for (const path of thumbnailPaths(answer['files'])) deps.files.allow(path);
  return answer;
}

/** Every shot thumbnail path in find_footage's files. */
export function thumbnailPaths(files: unknown): string[] {
  if (!Array.isArray(files)) return [];
  return files.flatMap((file: { shots?: { thumbnail?: unknown }[] }) =>
    (file.shots ?? []).flatMap((shot) =>
      typeof shot.thumbnail === 'string' ? [shot.thumbnail] : [],
    ),
  );
}

export interface FolderFile {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly video: boolean;
}

/** Pictures and clips in the B-roll folder, two levels deep, as find_broll ids them. */
export async function listBrollFolder(root: string): Promise<FolderFile[]> {
  const found: FolderFile[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (found.length >= MAX_FOLDER_FILES || entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory() && depth < 2) await walk(path, depth + 1);
      else if (entry.isFile()) pushMedia(found, { root, path });
    }
  };
  await walk(root, 0);
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

function pushMedia(found: FolderFile[], at: { root: string; path: string }): void {
  const ext = extname(at.path);
  if (!PICTURE.test(ext) && !VIDEO.test(ext)) return;
  const rel = relative(at.root, at.path).split(sep).join('/');
  found.push({ id: `folder:${rel}`, path: at.path, name: rel, video: VIDEO.test(ext) });
}

async function brollFolder(deps: BridgeDeps & { brollDir?: string }) {
  const dir = deps.brollDir ?? join(deps.files.home, 'B-roll');
  const files = await listBrollFolder(dir);
  for (const file of files) deps.files.allow(file.path);
  return { ok: true, dir, files };
}

type DepsHandler = (deps: BridgeDeps, ctx: RouteContext) => Promise<unknown>;

export function brollRoutes(deps: BridgeDeps & { brollDir?: string }): Route[] {
  const bind = (handler: DepsHandler) => (ctx: RouteContext) => handler(deps, ctx);
  return [
    { method: 'POST', path: '/api/broll/plan', handler: bind(planBroll) },
    { method: 'POST', path: '/api/broll/source', handler: bind(sourceBroll) },
    { method: 'POST', path: '/api/broll/get', handler: bind(getBroll) },
    { method: 'POST', path: '/api/broll/find', handler: bind(findBroll) },
    { method: 'POST', path: '/api/broll/check', handler: bind(checkBroll) },
    { method: 'POST', path: '/api/broll/footage', handler: bind(footage) },
    { method: 'GET', path: '/api/broll/folder', handler: () => brollFolder(deps) },
  ];
}
