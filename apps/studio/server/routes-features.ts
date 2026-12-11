// Routes for the newer tools: shorts (find_clips, clip_to_plan), brand vocabulary, analyze's
// cut notes (retakes and pace cuts), saved render options, the CC0 sound kit and caption fonts.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import { serveFile } from './media.js';
import { withPlan, type BridgeDeps } from './routes-plan.js';
import { outcomeBody } from './tool-port.js';
import { BridgeError } from './work-files.js';

/** Where the bridge finds bundled assets and keeps the studio's own per-clip settings. */
export interface FeatureDirs {
  /** packages/encode/assets/sfx (index.json plus the WAVs). */
  readonly sfxDir?: string;
  /** The repo's styles/ folder (captions.json and fonts per style). */
  readonly stylesDir?: string;
  /** Render options per clip; without it nothing is remembered. */
  readonly settings?: {
    read(rel: string): Promise<unknown>;
    write(rel: string, value: unknown): Promise<void>;
  };
}

type Deps = BridgeDeps & FeatureDirs;

const SAFE = /^[A-Za-z0-9._-]{1,128}$/u;

function safePart(value: string | undefined, what: string): string {
  if (value === undefined || !SAFE.test(value)) throw new BridgeError(400, `Not a valid ${what}`);
  return value;
}

async function brandVocabulary(deps: Deps, { body }: RouteContext) {
  return outcomeBody(await deps.tools.call('brand_vocabulary', pick(body, ['add', 'remove'])));
}

async function findClips(deps: Deps, { body, signal }: RouteContext) {
  const args = {
    analysisId: requireString(body, 'analysisId'),
    ...pick(body, ['prompt', 'length', 'maxClips']),
  };
  return outcomeBody(await deps.tools.call('find_clips', args, signal));
}

/** A clip as a checked plan; a long source's clip lives on its own analysis. */
async function clipToPlan(deps: Deps, { body }: RouteContext) {
  const analysisId = requireString(body, 'analysisId');
  const args = {
    analysisId,
    clipId: requireString(body, 'clipId'),
    ...pick(body, ['canvases', 'cover', 'title', 'hook', 'styleId']),
  };
  const outcome = await deps.tools.call('clip_to_plan', args);
  const cut = outcome.structured['cut'] as { analysisId?: unknown } | undefined;
  const planAnalysis = typeof cut?.analysisId === 'string' ? cut.analysisId : analysisId;
  return { ...(await withPlan(deps, { outcome, analysisId: planAnalysis })), planAnalysis };
}

async function cutNotes(deps: Deps, { params }: RouteContext) {
  return { ok: true, notes: (await deps.files.cutNotes(params['analysisId'] ?? '')) ?? null };
}

const optionsFile = (analysisId: string | undefined) =>
  `render-options/${safePart(analysisId, 'analysis id')}.json`;

async function readOptions(deps: Deps, { params }: RouteContext) {
  const saved = await deps.settings?.read(optionsFile(params['analysisId']));
  return { ok: true, options: saved ?? {} };
}

async function saveOptions(deps: Deps, { params, body }: RouteContext) {
  const options = body['options'];
  if (typeof options !== 'object' || options === null || Array.isArray(options))
    throw new BridgeError(400, '"options" must be an object');
  await deps.settings?.write(optionsFile(params['analysisId']), options);
  return { ok: true, options };
}

/** Plays one kit sound by id: the file named in the kit's own index, nothing else. */
async function sfxFile(deps: Deps, { req, res, params }: RouteContext) {
  const dir = deps.sfxDir;
  if (dir === undefined) throw new BridgeError(404, 'No sound kit here');
  const index = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')) as {
    assets?: { id?: string; file?: string }[];
  };
  const id = safePart(params['id'], 'sound id');
  const file = index.assets?.find((a) => a.id === id)?.file;
  if (file === undefined) throw new BridgeError(404, `No sound "${id}" in the kit`);
  await serveFile(req, res, join(dir, safePart(file, 'file')));
  return undefined;
}

async function styleCaptions(deps: Deps, { params }: RouteContext) {
  const dir = deps.stylesDir;
  if (dir === undefined) throw new BridgeError(404, 'No styles folder here');
  const style = safePart(params['styleId'], 'style id');
  const text = await readFile(join(dir, style, 'captions.json'), 'utf8').catch(() => '');
  if (text === '') throw new BridgeError(404, `Style "${style}" has no caption presets`);
  return { ok: true, captions: JSON.parse(text) as unknown };
}

async function styleFont(deps: Deps, { req, res, params }: RouteContext) {
  const dir = deps.stylesDir;
  if (dir === undefined) throw new BridgeError(404, 'No styles folder here');
  const file = safePart(params['file'], 'font file');
  if (!/\.(ttf|otf|woff2?)$/iu.test(file)) throw new BridgeError(400, 'Fonts only');
  await serveFile(req, res, join(dir, safePart(params['styleId'], 'style id'), 'fonts', file));
  return undefined;
}

type DepsHandler = (deps: Deps, ctx: RouteContext) => Promise<unknown>;

export function featureRoutes(deps: Deps): Route[] {
  const bind = (handler: DepsHandler) => (ctx: RouteContext) => handler(deps, ctx);
  return [
    { method: 'POST', path: '/api/brand-vocabulary', handler: bind(brandVocabulary) },
    { method: 'POST', path: '/api/clips/find', handler: bind(findClips) },
    { method: 'POST', path: '/api/clips/plan', handler: bind(clipToPlan) },
    { method: 'GET', path: '/api/cut-notes/:analysisId', handler: bind(cutNotes) },
    { method: 'GET', path: '/api/render-options/:analysisId', handler: bind(readOptions) },
    { method: 'POST', path: '/api/render-options/:analysisId', handler: bind(saveOptions) },
    { method: 'GET', path: '/api/sfx/:id', handler: bind(sfxFile) },
    { method: 'GET', path: '/api/style/:styleId/captions', handler: bind(styleCaptions) },
    { method: 'GET', path: '/api/style/:styleId/fonts/:file', handler: bind(styleFont) },
  ];
}
