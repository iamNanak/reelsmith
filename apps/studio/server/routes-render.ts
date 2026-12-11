// Render, job, look, asset, subtitle and media routes.
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import { streamJob } from './job-stream.js';
import { serveFile } from './media.js';
import type { BridgeDeps } from './routes-plan.js';
import { outcomeBody } from './tool-port.js';
import { BridgeError } from './work-files.js';

/** render's sound and look options: they apply to this render only, so every render sends them. */
export const RENDER_OPTION_KEYS = [
  'enhanceAudio',
  'censor',
  'emojis',
  'emojiOverrides',
  'transitions',
  'autoColour',
  'colourStrength',
] as const;

async function render(deps: BridgeDeps, { body }: RouteContext) {
  const options = (body['options'] ?? {}) as Record<string, unknown>;
  const args = {
    planId: requireString(body, 'planId'),
    ...pick(body, ['force']),
    ...pick(options, RENDER_OPTION_KEYS),
  };
  return outcomeBody(await deps.tools.call('render', args));
}

async function jobStatus(deps: BridgeDeps, { params }: RouteContext) {
  return outcomeBody(await deps.tools.call('job_status', { jobId: params['id'], waitMs: 0 }));
}

async function jobEvents(deps: BridgeDeps, { req, res, params }: RouteContext) {
  await streamJob(
    { req, res },
    { tools: deps.tools, jobId: params['id'] ?? '', waitMs: deps.pollMs },
  );
  return undefined;
}

async function cancel(deps: BridgeDeps, { params }: RouteContext) {
  return outcomeBody(await deps.tools.call('job_status', { jobId: params['id'], cancel: true }));
}

async function look(deps: BridgeDeps, { body }: RouteContext) {
  const args = pick(body, ['jobId', 'outputPath', 'canvas', 'atMs', 'layout', 'size']);
  const outcome = await deps.tools.call('look', args);
  const images = outcome.images.map((img) => `data:${img.mimeType};base64,${img.data}`);
  return { ...outcomeBody(outcome), images };
}

async function assets(deps: BridgeDeps) {
  return outcomeBody(await deps.tools.call('list_assets', {}));
}

async function install(deps: BridgeDeps, { body }: RouteContext) {
  return outcomeBody(await deps.tools.call('install_assets', pick(body, ['ids', 'kind', 'all'])));
}

async function subtitles(deps: BridgeDeps, { body }: RouteContext) {
  const args = { jobId: requireString(body, 'jobId'), ...pick(body, ['formats', 'translation']) };
  return outcomeBody(await deps.tools.call('export_subtitles', args));
}

async function media(deps: BridgeDeps, { req, res, query }: RouteContext) {
  const path = query.get('path') ?? '';
  if (path === '' || !deps.files.isServable(path)) {
    throw new BridgeError(403, 'Only the opened clip and files in the Reelsmith folder are served');
  }
  await serveFile(req, res, path);
  return undefined;
}

type DepsHandler = (deps: BridgeDeps, ctx: RouteContext) => Promise<unknown>;

export function renderRoutes(deps: BridgeDeps): Route[] {
  const bind = (handler: DepsHandler) => (ctx: RouteContext) => handler(deps, ctx);
  return [
    { method: 'POST', path: '/api/render', handler: bind(render) },
    { method: 'GET', path: '/api/jobs/:id', handler: bind(jobStatus) },
    { method: 'GET', path: '/api/jobs/:id/events', handler: bind(jobEvents) },
    { method: 'POST', path: '/api/jobs/:id/cancel', handler: bind(cancel) },
    { method: 'POST', path: '/api/look', handler: bind(look) },
    { method: 'GET', path: '/api/assets', handler: bind(assets) },
    { method: 'POST', path: '/api/assets/install', handler: bind(install) },
    { method: 'POST', path: '/api/subtitles', handler: bind(subtitles) },
    { method: 'GET', path: '/api/media', handler: bind(media) },
  ];
}
