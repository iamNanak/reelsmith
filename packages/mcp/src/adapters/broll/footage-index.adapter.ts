import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { DEFAULT_MAX_UPSCALE, framingFor } from '../../domain/footage-framing.js';
import { lookTags } from '../../domain/footage-shots.js';
import { wordsOf } from '../../domain/footage-words.js';
import type { FootageFile, FootageReport, FootageShot } from '../../ports/broll-library.port.js';
import { scanFootage, type FootageTools } from './footage-scan.js';

export interface FootageIndexOptions {
  readonly root: string;
  /** Index and thumbnails per video, under `<key>/`. */
  readonly cacheDir: string;
  /** The folder's videos (absolute paths). */
  readonly videos: () => Promise<string[]>;
  /** ffmpeg and ffprobe, found on first use; undefined when they are missing. */
  readonly tools: () => Promise<FootageTools | undefined>;
  /** Shots blown up more than this on a 9:16 frame are marked soft. Default 1.3. */
  readonly maxUpscale?: number;
}

/** Bump when the shot rules change: older indexes are then made again. */
const INDEX_VERSION = 2;
const INDEX_FILE = 'index.json';
const HEAD_BYTES = 1 << 20;

const IndexSchema = z.object({
  version: z.literal(INDEX_VERSION),
  durationMs: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  dropped: z.object({
    short: z.number(),
    black: z.number(),
    static: z.number(),
    overlay: z.number(),
  }),
  shots: z.array(
    z.object({
      startMs: z.number().int().nonnegative(),
      endMs: z.number().int().positive(),
      luma: z.number(),
      motion: z.number(),
      title: z.boolean(),
      crop: z.object({ top: z.number(), bottom: z.number() }),
      thumbnail: z.string(),
    }),
  ),
});
type IndexRecord = z.infer<typeof IndexSchema>;

/** The file's size, mtime and first and last MiB: a changed or replaced file gets a new key. */
async function keyOf(path: string): Promise<string> {
  const info = await stat(path);
  const hash = createHash('sha256').update(`${String(info.size)}:${String(info.mtimeMs)}`);
  const handle = await open(path, 'r');
  try {
    for (const at of [0, Math.max(0, info.size - HEAD_BYTES)]) {
      const buffer = Buffer.alloc(Math.min(HEAD_BYTES, info.size));
      await handle.read(buffer, 0, buffer.length, at);
      hash.update(buffer);
    }
  } finally {
    await handle.close();
  }
  return hash.digest('hex').slice(0, 24);
}

async function loadIndex(dir: string): Promise<IndexRecord | undefined> {
  const raw = await readFile(join(dir, INDEX_FILE), 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  const parsed = IndexSchema.safeParse(JSON.parse(raw) as unknown);
  return parsed.success ? parsed.data : undefined;
}

async function saveIndex(dir: string, record: IndexRecord): Promise<void> {
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `${INDEX_FILE}.${String(process.pid)}.tmp`);
  await writeFile(temp, `${JSON.stringify(record)}\n`);
  await rename(temp, join(dir, INDEX_FILE));
}

const URL_IN_NOTES = /https?:\/\/[^\s<>"']+/u;

/**
 * Words of the file's place in the folder and its notes file (`clip.mp4.txt` or `clip.txt`),
 * and the first link in the notes: the footage's original URL.
 */
async function fileFacts(root: string, path: string): Promise<{ tags: string[]; url?: string }> {
  const bare = path.slice(0, -extname(path).length);
  const notes = await Promise.all(
    [`${path}.txt`, `${bare}.txt`].map((file) => readFile(file, 'utf8').catch(() => '')),
  );
  const text = notes.join(' ');
  const url = URL_IN_NOTES.exec(text)?.[0];
  const tags = [
    ...new Set(wordsOf([relative(root, bare), text.replace(URL_IN_NOTES, ' ')].join(' '))),
  ];
  return url === undefined ? { tags } : { tags, url };
}

async function asFile(
  root: string,
  at: { path: string; record: IndexRecord; maxUpscale: number },
): Promise<FootageFile> {
  const rel = relative(root, at.path).split(sep).join('/');
  const { tags, url } = await fileFacts(root, at.path);
  const { width, height } = at.record;
  const shots: FootageShot[] = at.record.shots.map((s) => {
    const framing = framingFor({ width, height }, s.crop);
    return {
      id: `shot:${rel}#${String(s.startMs)}`,
      ...{ path: at.path, startMs: s.startMs, endMs: s.endMs, luma: s.luma, motion: s.motion },
      ...{ title: s.title, tags: [...new Set([...tags, ...lookTags(s)])], width, height },
      ...{ crop: s.crop, onWhite: framing.onWhite, scale: framing.scale },
      soft: framing.scale > at.maxUpscale,
      ...(s.thumbnail === '' ? {} : { thumbnail: s.thumbnail }),
      ...(url === undefined ? {} : { sourceUrl: url }),
    };
  });
  const { durationMs, dropped } = at.record;
  return { file: rel, path: at.path, durationMs, width, height, shots, dropped };
}

type Indexed = { record: IndexRecord } | { problem: string };

async function build(options: FootageIndexOptions, at: { path: string; dir: string }) {
  const tools = await options.tools();
  if (tools === undefined) return { problem: 'ffmpeg and ffprobe were not found' };
  const scanned = await scanFootage(tools, at);
  if (!scanned.ok) return { problem: scanned.error };
  const { durationMs, width, height, dropped, thumbnails } = scanned.value;
  const shots = scanned.value.shots.map((s, k) => ({ ...s, thumbnail: thumbnails[k] ?? '' }));
  const record: IndexRecord = { version: INDEX_VERSION, durationMs, width, height, dropped, shots };
  await saveIndex(at.dir, record);
  return { record };
}

/** Bounds a wait by a timer and the caller's signal; the work itself goes on. */
function within(work: Promise<unknown>, req: { waitMs: number; signal?: AbortSignal | undefined }) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, req.waitMs);
    req.signal?.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
    void work.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export interface FootageIndex {
  report(req: { waitMs: number; signal?: AbortSignal | undefined }): Promise<FootageReport>;
}

/**
 * Videos in the user's folder indexed into shots one at a time in the background (cached by
 * key); a report waits a while and lists what is still running as pending.
 */
export function createFootageIndex(options: FootageIndexOptions): FootageIndex {
  const running = new Map<string, Promise<Indexed>>();
  const done = new Map<string, Indexed>();
  let queue: Promise<unknown> = Promise.resolve();
  const indexOf = (path: string, key: string): Promise<Indexed> => {
    const dir = join(options.cacheDir, key);
    const found = running.get(key);
    if (found !== undefined) return found;
    const job = queue.then(async () => {
      const cached = await loadIndex(dir);
      const result =
        cached === undefined ? await build(options, { path, dir }) : { record: cached };
      done.set(key, result);
      return result;
    });
    queue = job.catch(() => undefined);
    running.set(key, job);
    return job;
  };
  return {
    async report(req) {
      const videos = await options.videos();
      const keyed = await Promise.all(
        videos.map(async (path) => ({ path, key: await keyOf(path).catch(() => undefined) })),
      );
      const known = keyed.filter((k): k is { path: string; key: string } => k.key !== undefined);
      await within(Promise.all(known.map((k) => indexOf(k.path, k.key))), req);
      const maxUpscale = options.maxUpscale ?? DEFAULT_MAX_UPSCALE;
      return reportOf(options.root, { known, done, maxUpscale });
    },
  };
}

async function reportOf(
  root: string,
  at: {
    known: readonly { path: string; key: string }[];
    done: ReadonlyMap<string, Indexed>;
    maxUpscale: number;
  },
): Promise<FootageReport> {
  const files: FootageFile[] = [];
  const pending: string[] = [];
  const problems: { file: string; message: string }[] = [];
  for (const { path, key } of at.known) {
    const rel = relative(root, path).split(sep).join('/');
    const result = at.done.get(key);
    if (result === undefined) pending.push(rel);
    else if ('problem' in result) problems.push({ file: rel, message: result.problem });
    else files.push(await asFile(root, { path, record: result.record, maxUpscale: at.maxUpscale }));
  }
  return { files, maxUpscale: at.maxUpscale, pending, problems };
}
