// Streams a rendered MP4 (or the source clip) with HTTP Range support, so the player can seek.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path';

export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/**
 * One `bytes=` range (the only kind a <video> sends). undefined: no header, send the whole
 * file. 'invalid': answer 416.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): ByteRange | 'invalid' | undefined {
  if (header === undefined || header === '') return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null || size === 0) return 'invalid';
  const [, from = '', to = ''] = match;
  return from === '' ? suffixRange(to, size) : boundedRange(from, to, size);
}

/** `bytes=A-` or `bytes=A-B`, clamped to the file. */
function boundedRange(from: string, to: string, size: number): ByteRange | 'invalid' {
  const start = Number(from);
  const end = to === '' ? size - 1 : Math.min(Number(to), size - 1);
  return start > end || start >= size ? 'invalid' : { start, end };
}

/** `bytes=-N`: the last N bytes. */
function suffixRange(to: string, size: number): ByteRange | 'invalid' {
  const suffix = Number(to);
  if (to === '' || suffix === 0) return 'invalid';
  return { start: Math.max(0, size - suffix), end: size - 1 };
}

const TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.srt': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

export async function serveFile(req: IncomingMessage, res: ServerResponse, path: string) {
  const { size } = await stat(path);
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
  const range = parseRange(req.headers.range, size);
  if (range === 'invalid') {
    res.writeHead(416, { 'content-range': `bytes */${String(size)}` });
    res.end();
    return;
  }
  const base = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
  if (range === undefined) {
    res.writeHead(200, { ...base, 'content-length': String(size) });
    createReadStream(path).pipe(res);
    return;
  }
  res.writeHead(206, {
    ...base,
    'content-length': String(range.end - range.start + 1),
    'content-range': `bytes ${String(range.start)}-${String(range.end)}/${String(size)}`,
  });
  createReadStream(path, { start: range.start, end: range.end }).pipe(res);
}
