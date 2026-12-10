// AI Producer routes: comment to edit, and named versions (save, list, restore as a new step).
import { requireString, type Route, type RouteContext } from '../http-kit.js';
import type { BridgeDeps } from '../routes-plan.js';
import { BridgeError } from '../work-files.js';
import type { CommentTarget } from './edit-agent.port.js';
import { checkCommands } from './ops-check.js';
import { restoreCommands } from './plan-restore.js';
import {
  applyCommands,
  assetLists,
  captionSize,
  idsOf,
  loadClip,
  type ProducerDeps,
} from './producer-kit.js';
import { mediaRoutes } from './routes-media.js';
import { safeName } from './studio-store.js';

export type { ProducerDeps } from './producer-kit.js';

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function parseTarget(raw: unknown): CommentTarget {
  const t = (raw ?? {}) as Record<string, unknown>;
  if (
    t['kind'] === 'words' &&
    isInt(t['startWord']) &&
    isInt(t['endWord']) &&
    t['startWord'] <= t['endWord']
  ) {
    return { kind: 'words', startWord: t['startWord'], endWord: t['endWord'] };
  }
  if (
    t['kind'] === 'item' &&
    typeof t['path'] === 'string' &&
    isNum(t['startMs']) &&
    isNum(t['endMs'])
  ) {
    return { kind: 'item', path: t['path'].slice(0, 80), startMs: t['startMs'], endMs: t['endMs'] };
  }
  throw new BridgeError(
    400,
    'target must be { kind: "words", startWord, endWord } or { kind: "item", path, startMs, endMs }',
  );
}

async function comment(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const ids = idsOf(body);
  const text = requireString(body, 'comment').trim().slice(0, 500);
  const target = parseTarget(body['target']);
  const { plan, analysis } = await loadClip(deps, ids);
  const { sounds } = await assetLists(deps);
  const ctx = { comment: text, target, plan, words: analysis.transcript.words, sounds };
  const answer = await p.agent.propose({ ...ctx, captionSizePx: await captionSize(p, plan) });
  if (answer.kind === 'none') return { ok: false, understood: false, message: answer.message };
  const issues = checkCommands(answer.commands);
  if (issues.length > 0) return { ok: false, understood: true, issues, source: answer.source };
  const applied = await applyCommands(deps, {
    ...ids,
    commands: answer.commands,
    description: text,
  });
  return {
    ...applied,
    understood: true,
    source: answer.source,
    note: answer.note,
    commands: answer.commands,
  };
}

export interface Version {
  readonly id: string;
  readonly name: string;
  readonly planId: string;
  readonly createdAt: string;
  readonly thumb?: string;
}

const versionsFile = (analysisId: string) => `versions/${safeName(analysisId)}.json`;

async function readVersions(p: ProducerDeps, analysisId: string): Promise<Version[]> {
  const saved = (await p.store.read(versionsFile(analysisId))) as
    { versions?: Version[] } | undefined;
  return Array.isArray(saved?.versions) ? saved.versions : [];
}

async function listVersions(_deps: BridgeDeps, p: ProducerDeps, { params }: RouteContext) {
  return { ok: true, versions: await readVersions(p, params['analysisId'] ?? '') };
}

async function saveVersion(_deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const { analysisId, planId } = idsOf(body);
  const name = requireString(body, 'name').trim().slice(0, 60);
  const thumb =
    typeof body['thumb'] === 'string' && body['thumb'].startsWith('data:image/')
      ? body['thumb']
      : undefined;
  const versions = await readVersions(p, analysisId);
  const id = `v-${String(versions.reduce((n, v) => Math.max(n, Number(v.id.slice(2)) || 0), 0) + 1)}`;
  const version: Version = {
    id,
    name,
    planId,
    createdAt: new Date().toISOString(),
    ...(thumb === undefined ? {} : { thumb }),
  };
  const next = [...versions, version];
  await p.store.write(versionsFile(analysisId), { version: 1, versions: next });
  return { ok: true, versions: next };
}

async function restoreVersion(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const ids = idsOf(body);
  const version = (await readVersions(p, ids.analysisId)).find((v) => v.id === body['versionId']);
  if (version === undefined) throw new BridgeError(404, 'No such version');
  const current = await loadClip(deps, ids);
  const target = await loadClip(deps, { analysisId: ids.analysisId, planId: version.planId });
  const { commands, unrestorable } = restoreCommands(current.plan, target.plan);
  if (commands.length === 0) {
    return { ok: true, unchanged: true, planId: ids.planId, plan: current.plan, unrestorable };
  }
  const description = `Restore “${version.name}”`;
  const answer = await applyCommands(deps, { ...ids, commands, description });
  return { ...answer, exact: answer['planId'] === version.planId, unrestorable };
}

type Handler = (deps: BridgeDeps, p: ProducerDeps, ctx: RouteContext) => Promise<unknown>;

export function producerRoutes(deps: BridgeDeps, p: ProducerDeps): Route[] {
  const bind = (handler: Handler) => (ctx: RouteContext) => handler(deps, p, ctx);
  return [
    { method: 'POST', path: '/api/comment', handler: bind(comment) },
    { method: 'GET', path: '/api/versions/:analysisId', handler: bind(listVersions) },
    { method: 'POST', path: '/api/versions', handler: bind(saveVersion) },
    { method: 'POST', path: '/api/versions/restore', handler: bind(restoreVersion) },
    ...mediaRoutes(deps, p),
  ];
}
