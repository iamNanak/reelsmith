import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HttpClient } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { BrollCandidate, BrollFile, BrollThumbnail } from '../../ports/broll-library.port.js';
import { getCapped, pictureType } from './http-body.js';
import {
  parseItem,
  searchCandidates,
  toCandidate,
  usable,
  type OpenverseItem,
} from './openverse-items.js';

export const OPENVERSE_API = 'https://api.openverse.org/v1/images/';
const MAX_JSON_BYTES = 2_000_000;
const MAX_THUMB_BYTES = 400_000;
/** Each picture at most this big: B-roll never needs more. */
const MAX_PICTURE_BYTES = 15_000_000;
/** Anonymous Openverse allows 100 calls a minute; stay well under it. */
const MIN_INTERVAL_MS = 700;
const RETRY_AFTER_MS = 1_500;
/** Openverse can take 15 s on a query it has not seen; searches run side by side. */
const API_TIMEOUT_MS = 25_000;
const UUID = /^[0-9a-f-]{36}$/u;

export interface OpenverseOptions {
  readonly http: HttpClient;
  /** Downloads and their provenance records go in `<cacheDir>/openverse/`. */
  readonly cacheDir: string;
  readonly now?: () => Date;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly minIntervalMs?: number;
}

export interface OpenverseSource {
  search(
    query: string,
    limit: number,
    signal?: AbortSignal,
  ): Promise<Result<BrollCandidate[], EngineError>>;
  fetch(uuid: string, signal?: AbortSignal): Promise<Result<BrollFile, EngineError>>;
  thumbnail(uuid: string, signal?: AbortSignal): Promise<BrollThumbnail | undefined>;
}

const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Openverse calls started at least `gap` apart (several may be in flight: one slow search does
 * not hold up the rest), with one retry on a 5xx or a rate limit.
 */
function apiCaller(options: OpenverseOptions) {
  const sleep = options.sleep ?? realSleep;
  const gap = options.minIntervalMs ?? MIN_INTERVAL_MS;
  let nextSlot = Number.NEGATIVE_INFINITY;
  const once = async (url: string, maxBytes: number, signal?: AbortSignal) => {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + gap;
    if (slot > now) await sleep(slot - now);
    return getCapped({ http: options.http, url, maxBytes, signal, timeoutMs: API_TIMEOUT_MS });
  };
  return async (url: string, maxBytes: number, signal?: AbortSignal) => {
    const first = await once(url, maxBytes, signal);
    if (first.ok || !/HTTP (?:5\d\d|429)/u.test(first.error.message)) return first;
    await sleep(RETRY_AFTER_MS);
    return once(url, maxBytes, signal);
  };
}

function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
}

async function onDisk(dir: string, uuid: string): Promise<BrollFile | undefined> {
  const recordPath = join(dir, `${uuid}.json`);
  const record = parseJson(await readFile(recordPath).catch(() => Buffer.from('')));
  const parsed = record as { candidate?: BrollCandidate; file?: string } | undefined;
  if (parsed?.candidate === undefined || parsed.file === undefined) return undefined;
  const path = join(dir, parsed.file);
  const there = await stat(path).catch(() => undefined);
  return there?.isFile() === true
    ? { candidate: parsed.candidate, path, recordPath, downloadedBytes: 0 }
    : undefined;
}

type ApiCall = ReturnType<typeof apiCaller>;

interface Ctx {
  readonly call: ApiCall;
  readonly http: HttpClient;
  readonly dir: string;
  readonly now: () => Date;
}

const unknownId = (uuid: string) =>
  err(
    engineError(
      'BROLL_UNKNOWN',
      `"${uuid}" is not an Openverse picture.`,
      'Use an id find_broll returned.',
    ),
  );

async function detail(
  ctx: Ctx,
  uuid: string,
  signal?: AbortSignal,
): Promise<Result<OpenverseItem, EngineError>> {
  const body = await ctx.call(`${OPENVERSE_API}${uuid}/`, MAX_JSON_BYTES, signal);
  if (!body.ok) return body;
  const item = parseItem(parseJson(body.value));
  return item === undefined ? unknownId(uuid) : ok(item);
}

/** Writes the picture (`.part`, then renamed) and its provenance record beside it. */
async function save(ctx: Ctx, item: OpenverseItem, bytes: Buffer): Promise<BrollFile | undefined> {
  const type = pictureType(bytes);
  if (type === undefined) return undefined;
  await mkdir(ctx.dir, { recursive: true });
  const file = `${item.id}.${type}`;
  const path = join(ctx.dir, file);
  await writeFile(`${path}.part`, bytes);
  await rename(`${path}.part`, path);
  const candidate = toCandidate(item);
  const recordPath = join(ctx.dir, `${item.id}.json`);
  const downloadedAt = ctx.now().toISOString();
  const record = { candidate, file, url: item.url, provider: item.provider, downloadedAt };
  await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  return { candidate, path, recordPath, downloadedBytes: bytes.length };
}

async function download(
  ctx: Ctx,
  item: OpenverseItem,
  signal?: AbortSignal,
): Promise<Result<BrollFile, EngineError>> {
  if (!usable(item)) {
    const what = `"${item.title ?? item.id}" is not a CC0 or public-domain picture Reelsmith can use (${item.license}).`;
    return err(engineError('BROLL_NOT_FREE', what, 'Pick another picture.'));
  }
  const got = await getCapped({
    http: ctx.http,
    url: item.url,
    maxBytes: MAX_PICTURE_BYTES,
    signal,
    timeoutMs: 30_000,
  });
  if (!got.ok) return got;
  const saved = await save(ctx, item, got.value);
  if (saved !== undefined) return ok(saved);
  return err(
    engineError(
      'BROLL_NOT_A_PICTURE',
      `${item.url} is not a JPEG, PNG or WebP.`,
      'Pick another picture.',
    ),
  );
}

async function fetchPicture(
  ctx: Ctx,
  uuid: string,
  signal?: AbortSignal,
): Promise<Result<BrollFile, EngineError>> {
  if (!UUID.test(uuid)) return unknownId(uuid);
  const cached = await onDisk(ctx.dir, uuid);
  if (cached !== undefined) return ok(cached);
  const item = await detail(ctx, uuid, signal);
  return item.ok ? download(ctx, item.value, signal) : item;
}

async function search(
  ctx: Ctx,
  { query, limit, signal }: { query: string; limit: number; signal?: AbortSignal | undefined },
) {
  const pageSize = String(Math.min(20, limit * 3));
  const params = new URLSearchParams({
    q: query,
    license: 'cc0,pdm',
    page_size: pageSize,
    mature: 'false',
  });
  const body = await ctx.call(`${OPENVERSE_API}?${params.toString()}`, MAX_JSON_BYTES, signal);
  return body.ok ? ok(searchCandidates(parseJson(body.value), limit)) : body;
}

async function thumbnail(ctx: Ctx, uuid: string, signal?: AbortSignal) {
  if (!UUID.test(uuid)) return undefined;
  const body = await ctx.call(`${OPENVERSE_API}${uuid}/thumb/`, MAX_THUMB_BYTES, signal);
  const type = body.ok ? pictureType(body.value) : undefined;
  return body.ok && type !== undefined
    ? { data: new Uint8Array(body.value), mimeType: MIME[type] }
    : undefined;
}

/**
 * CC0 and public-domain pictures from Openverse (which indexes Flickr, Wikimedia Commons and
 * museum collections). The licence is checked again before every download; each picture is
 * kept with a provenance record (licence, creator, source page, date) and reused after.
 */
export function createOpenverseSource(options: OpenverseOptions): OpenverseSource {
  const ctx: Ctx = {
    call: apiCaller(options),
    http: options.http,
    dir: join(options.cacheDir, 'openverse'),
    now: options.now ?? (() => new Date()),
  };
  return {
    search: (query, limit, signal) => search(ctx, { query, limit, signal }),
    fetch: (uuid, signal) => fetchPicture(ctx, uuid, signal),
    thumbnail: (uuid, signal) => thumbnail(ctx, uuid, signal),
  };
}
