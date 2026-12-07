import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { err, ok, type Result } from '@reelsmith/schema';
import type { HttpClient, HttpFailure } from './http-get.adapter.js';

/**
 * Downloads one file to `<path>.part`, resuming from what is already there, checks its size and
 * sha256, then renames it into place. A wrong file is deleted; a cut connection keeps the part.
 */
export interface DownloadTarget {
  readonly url: string;
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}

export interface DownloadContext {
  readonly http: HttpClient;
  readonly signal?: AbortSignal | undefined;
  /** Called with every chunk's length, for progress. */
  readonly onBytes: (bytes: number) => void;
}

export interface DownloadProblem {
  readonly kind: HttpFailure['kind'] | 'checksum';
  readonly reason: string;
}

const ATTEMPTS = 3;

export async function sizeOf(path: string): Promise<number | undefined> {
  const info = await stat(path).catch(() => undefined);
  return info?.size;
}

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'));
      });
  });
}

/** Appends (or writes, when the server ignored the range) the body to the part file. */
async function receive(
  part: string,
  target: DownloadTarget,
  ctx: DownloadContext,
): Promise<Result<void, DownloadProblem>> {
  const from = (await sizeOf(part)) ?? 0;
  const got = await ctx.http.get(target.url, { from, signal: ctx.signal });
  if (!got.ok) return got;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      ctx.onBytes(chunk.length);
      done(null, chunk);
    },
  });
  const out = createWriteStream(part, { flags: got.value.start === 0 ? 'w' : 'a' });
  try {
    await pipeline(got.value.body, counter, out, ctx.signal ? { signal: ctx.signal } : {});
    return ok(undefined);
  } catch (error) {
    if (ctx.signal?.aborted === true) return err({ kind: 'aborted', reason: 'aborted' });
    return err({ kind: 'network', reason: `connection lost (${(error as Error).message})` });
  }
}

/** After a failed attempt: true to try again (resume, or start over after a refused range). */
async function retryable(part: string, have: number, problem: DownloadProblem) {
  if (problem.kind === 'aborted' || problem.kind === 'checksum') return false;
  if (problem.kind === 'http') {
    if (have === 0) return false;
    await rm(part, { force: true });
    return true;
  }
  return ((await sizeOf(part)) ?? 0) > have;
}

/** Fetches until the part file has every byte, resuming after a dropped connection. */
async function fill(part: string, target: DownloadTarget, ctx: DownloadContext) {
  let last: Result<void, DownloadProblem> = ok(undefined);
  for (let attempt = 0; attempt <= ATTEMPTS; attempt += 1) {
    const have = (await sizeOf(part)) ?? 0;
    if (have === target.size) return ok(undefined);
    if (have > target.size) await rm(part, { force: true });
    last = await receive(part, target, ctx);
    if (!last.ok && !(await retryable(part, have, last.error))) return last;
  }
  return last;
}

/** Size and sha256 of the finished part; a wrong file is deleted. */
async function verify(
  part: string,
  target: DownloadTarget,
): Promise<Result<void, DownloadProblem>> {
  const size = (await sizeOf(part)) ?? 0;
  if (size < target.size) {
    return err({ kind: 'network', reason: `got ${String(size)} of ${String(target.size)} bytes` });
  }
  if (size === target.size && (await sha256File(part)) === target.sha256) return ok(undefined);
  await rm(part, { force: true });
  return err({ kind: 'checksum', reason: 'sha256 mismatch' });
}

export async function downloadVerified(
  target: DownloadTarget,
  ctx: DownloadContext,
): Promise<Result<void, DownloadProblem>> {
  await mkdir(dirname(target.path), { recursive: true });
  const part = `${target.path}.part`;
  const filled = await fill(part, target, ctx);
  if (!filled.ok) return filled;
  const checked = await verify(part, target);
  if (!checked.ok) return checked;
  await rename(part, target.path);
  return ok(undefined);
}
