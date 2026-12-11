// B-roll research routes: the seven research tools (brief → candidates → window QC → approved
// download → place → credits) and the clip's saved research record, so the user can come back.
import { join } from 'node:path';
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import { withImages } from './routes-broll.js';
import type { BridgeDeps } from './routes-plan.js';
import { outcomeBody } from './tool-port.js';
import { isInside } from './work-files.js';

type Deps = BridgeDeps & { brollDir?: string };

const researchId = (body: Record<string, unknown>) => requireString(body, 'researchId');

async function research(deps: Deps, { body }: RouteContext) {
  const args = {
    analysisId: requireString(body, 'analysisId'),
    topic: requireString(body, 'topic'),
    ...pick(body, ['planId', 'subjects', 'fixes']),
  };
  return outcomeBody(await deps.tools.call('research_broll', args));
}

async function candidates(deps: Deps, { body }: RouteContext) {
  const args = { researchId: researchId(body), ...pick(body, ['candidates']) };
  return outcomeBody(await deps.tools.call('log_broll_candidate', args));
}

async function checkWindow(deps: Deps, { body, signal }: RouteContext) {
  const args = { researchId: researchId(body), ...pick(body, ['windows', 'downloadHeight']) };
  return withImages(await deps.tools.call('check_broll_window', args, signal));
}

async function planDownload(deps: Deps, { body }: RouteContext) {
  const args = {
    researchId: researchId(body),
    kind: requireString(body, 'kind'),
    ...pick(body, ['candidates', 'height']),
  };
  return outcomeBody(await deps.tools.call('plan_broll_download', args));
}

/** Only ever called after the user pressed Approve (or Dry run) on the list. */
async function download(deps: Deps, { body, signal }: RouteContext) {
  const args = {
    researchId: researchId(body),
    approvalToken: requireString(body, 'approvalToken'),
    dryRun: body['dryRun'] === true,
  };
  return outcomeBody(await deps.tools.call('download_broll', args, signal));
}

async function place(deps: Deps, { body }: RouteContext) {
  const args = { researchId: researchId(body), ...pick(body, ['planId']) };
  return outcomeBody(await deps.tools.call('place_broll_windows', args));
}

async function credits(deps: Deps, { body }: RouteContext) {
  const args = { researchId: researchId(body), ...pick(body, ['jobId', 'windows']) };
  const answer = outcomeBody(await deps.tools.call('write_broll_credits', args));
  if (typeof answer['path'] === 'string') deps.files.allow(answer['path']);
  return answer;
}

interface SavedCandidate {
  readonly platform?: unknown;
  readonly source?: unknown;
}

/** The clip's record (?id= the one last used); its B-roll folder files may then play. */
async function saved(deps: Deps, { params, query }: RouteContext) {
  const id = query.get('id') ?? undefined;
  const record = await deps.files.research(params['analysisId'] ?? '', id);
  allowFolderFiles(deps, (record?.['candidates'] ?? []) as readonly SavedCandidate[]);
  return { ok: true, record: record ?? null };
}

function allowFolderFiles(deps: Deps, list: readonly SavedCandidate[]): void {
  const folder = deps.brollDir ?? join(deps.files.home, 'B-roll');
  for (const c of list) {
    if (c.platform === 'file' && typeof c.source === 'string' && isInside(c.source, folder))
      deps.files.allow(c.source);
  }
}

type DepsHandler = (deps: Deps, ctx: RouteContext) => Promise<unknown>;

export function researchRoutes(deps: Deps): Route[] {
  const bind = (handler: DepsHandler) => (ctx: RouteContext) => handler(deps, ctx);
  const at = (path: string) => `/api/broll/research${path}`;
  return [
    { method: 'GET', path: at('/:analysisId'), handler: bind(saved) },
    { method: 'POST', path: at(''), handler: bind(research) },
    { method: 'POST', path: at('/candidates'), handler: bind(candidates) },
    { method: 'POST', path: at('/check'), handler: bind(checkWindow) },
    { method: 'POST', path: at('/download-plan'), handler: bind(planDownload) },
    { method: 'POST', path: at('/download'), handler: bind(download) },
    { method: 'POST', path: at('/place'), handler: bind(place) },
    { method: 'POST', path: at('/credits'), handler: bind(credits) },
  ];
}
