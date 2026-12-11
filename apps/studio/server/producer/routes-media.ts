// Producer routes that bring media in: uploads, joining clips, style from a link or file, and the
// brand kit.
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { StyleProfileSchema } from '@reelsmith/schema';
import { requireString, type Route, type RouteContext } from '../http-kit.js';
import type { BridgeDeps } from '../routes-plan.js';
import { BridgeError } from '../work-files.js';
import { brandCommands, EMPTY_KIT, parseBrandKit, type BrandKit } from './brand-kit.js';
import { joinClips, sidecarName } from './join-clips.js';
import { applyCommands, assetLists, idsOf, loadClip, type ProducerDeps } from './producer-kit.js';
import { styleCommands } from './style-apply.js';
import { fetchReference, learnStyle } from './style-learn.js';
import { safeName } from './studio-store.js';

const MAX_UPLOAD_BYTES = 4 * 1024 ** 3;

/** Streams the request body to `<home>/.studio/uploads/`, so a dropped file gets a real path. */
async function upload(deps: BridgeDeps, p: ProducerDeps, { req, query }: RouteContext) {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_UPLOAD_BYTES) throw new BridgeError(413, 'Files up to 4 GB can be dropped.');
  const name = safeName(query.get('name') ?? 'clip.mp4', 'clip.mp4');
  const path = await p.store.path(`uploads/${String(Date.now())}-${name}`);
  await pipeline(req, createWriteStream(path));
  deps.files.allow(path);
  return { ok: true, path };
}

function stringList(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && v !== '')) {
    throw new BridgeError(400, `"${key}" must be a list of file paths`);
  }
  return value as string[];
}

async function join(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const joined = await joinClips(p, stringList(body, 'paths'));
  deps.files.allow(joined.path);
  return { ok: true, ...joined };
}

async function joinInfo(_deps: BridgeDeps, p: ProducerDeps, { query }: RouteContext) {
  const saved = (await p.store.read(sidecarName(query.get('path') ?? ''))) as
    { segments?: unknown } | undefined;
  return { ok: true, segments: Array.isArray(saved?.segments) ? saved.segments : [] };
}

async function styleLearn(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const name =
    typeof body['name'] === 'string' && body['name'].trim() !== ''
      ? body['name'].trim().slice(0, 80)
      : 'Reference style';
  const link = typeof body['link'] === 'string' ? body['link'] : undefined;
  const file = link === undefined ? requireString(body, 'path') : await fetchReference(p, link);
  return {
    ...(await learnStyle(deps.tools, { files: [file], name, pollMs: deps.pollMs })),
    reference: file,
  };
}

async function styleApply(deps: BridgeDeps, _p: ProducerDeps, { body }: RouteContext) {
  const ids = idsOf(body);
  const parsed = StyleProfileSchema.safeParse(body['profile']);
  if (!parsed.success) throw new BridgeError(400, '"profile" must be a clone_style profile');
  const profile = parsed.data;
  const { plan, analysis } = await loadClip(deps, ids);
  const tracks = (await assetLists(deps)).musicTracks;
  const commands = styleCommands({ profile, plan, words: analysis.transcript.words, tracks });
  return applyCommands(deps, { ...ids, commands, description: `Style from “${profile.name}”` });
}

async function readKit(p: ProducerDeps): Promise<BrandKit> {
  const saved = await p.store.read('brand-kit.json');
  return saved === undefined ? EMPTY_KIT : parseBrandKit(saved as Record<string, unknown>);
}

async function getBrand(_deps: BridgeDeps, p: ProducerDeps) {
  return { ok: true, kit: await readKit(p) };
}

async function saveBrand(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const kit = parseBrandKit(body);
  for (const path of [kit.logoPath, kit.introPath, kit.outroPath])
    if (path !== undefined) deps.files.allow(path);
  await p.store.write('brand-kit.json', kit);
  return { ok: true, kit };
}

async function applyBrand(deps: BridgeDeps, p: ProducerDeps, { body }: RouteContext) {
  const ids = idsOf(body);
  const kit = await readKit(p);
  const { plan, analysis } = await loadClip(deps, ids);
  const spoken = analysis.transcript.words.map((w) => w.text).join(' ');
  const commands = brandCommands(kit, { plan, spoken });
  if (commands.length === 0) return { ok: true, unchanged: true, planId: ids.planId, plan };
  return applyCommands(deps, { ...ids, commands, description: `Brand kit “${kit.name}”` });
}

async function installFonts(deps: BridgeDeps, p: ProducerDeps) {
  const kit = await readKit(p);
  if (kit.fontIds.length === 0) return { ok: true, text: 'No fonts in the brand kit.' };
  const outcome = await deps.tools.call('install_assets', { ids: kit.fontIds });
  return { ok: !outcome.isError, text: outcome.text, ...outcome.structured };
}

type Handler = (deps: BridgeDeps, p: ProducerDeps, ctx: RouteContext) => Promise<unknown>;

export function mediaRoutes(deps: BridgeDeps, p: ProducerDeps): Route[] {
  const bind = (handler: Handler) => (ctx: RouteContext) => handler(deps, p, ctx);
  return [
    { method: 'POST', path: '/api/upload', handler: bind(upload), raw: true },
    { method: 'POST', path: '/api/join', handler: bind(join) },
    { method: 'GET', path: '/api/join-info', handler: bind(joinInfo) },
    { method: 'POST', path: '/api/style/learn', handler: bind(styleLearn) },
    { method: 'POST', path: '/api/style/apply', handler: bind(styleApply) },
    { method: 'GET', path: '/api/brand', handler: bind(getBrand) },
    { method: 'POST', path: '/api/brand', handler: bind(saveBrand) },
    { method: 'POST', path: '/api/brand/apply', handler: bind(applyBrand) },
    { method: 'POST', path: '/api/brand/fonts', handler: bind(installFonts) },
  ];
}
