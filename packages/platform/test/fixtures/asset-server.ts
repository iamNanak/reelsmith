import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateRawSync } from 'node:zlib';

/**
 * A local HTTP server standing in for GitHub / Hugging Face in the asset store's tests: byte
 * ranges, redirects, a connection that drops part-way, slow bodies and request logging.
 */
export interface ServedFile {
  readonly body: Buffer;
  /** The first full request is cut after this many bytes (to test resume). */
  readonly dropAfter?: number;
  /** Pause between 1 KB chunks (to test abort). */
  readonly chunkDelayMs?: number;
  /** Answer 302 to this path instead. */
  readonly redirectTo?: string;
  /** Ignore Range headers (answer 200 with the whole body). */
  readonly noRanges?: boolean;
}

export interface LoggedRequest {
  readonly url: string;
  readonly range: string | undefined;
  readonly userAgent: string | undefined;
}

export interface AssetServer {
  readonly origin: string;
  readonly requests: LoggedRequest[];
  url(path: string): string;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Reply {
  readonly res: ServerResponse;
  readonly file: ServedFile;
  /** Cut the connection after `file.dropAfter` bytes. */
  readonly drop: boolean;
}

async function sendBody(body: Buffer, { res, file, drop }: Reply) {
  const limit = drop ? (file.dropAfter ?? body.length) : body.length;
  for (let at = 0; at < limit; at += 1024) {
    if (res.destroyed) return;
    res.write(body.subarray(at, Math.min(limit, at + 1024)));
    if (file.chunkDelayMs !== undefined) await sleep(file.chunkDelayMs);
  }
  if (!drop) {
    res.end();
    return;
  }
  // Let the bytes reach the client before the connection drops.
  await new Promise((resolve) => res.write(Buffer.alloc(0), resolve));
  await sleep(50);
  res.socket?.destroy();
}

function rangeStart(req: IncomingMessage, file: ServedFile): number {
  const match = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
  return match === null || file.noRanges === true ? 0 : Number(match[1]);
}

function serve(req: IncomingMessage, reply: Omit<Reply, 'drop'> & { first: boolean }) {
  const { res, file } = reply;
  if (file.redirectTo !== undefined) {
    res.writeHead(302, { location: file.redirectTo }).end();
    return;
  }
  const from = rangeStart(req, file);
  const total = file.body.length;
  if (from >= total && from > 0) {
    res.writeHead(416).end();
    return;
  }
  const body = file.body.subarray(from);
  const range = `bytes ${String(from)}-${String(total - 1)}/${String(total)}`;
  const headers = {
    'content-length': String(body.length),
    ...(from > 0 ? { 'content-range': range } : {}),
  };
  res.writeHead(from > 0 ? 206 : 200, headers);
  const drop = reply.first && from === 0 && file.dropAfter !== undefined;
  void sendBody(body, { res, file, drop });
}

export async function startAssetServer(
  files: Readonly<Record<string, ServedFile>>,
): Promise<AssetServer> {
  const requests: LoggedRequest[] = [];
  const seen = new Set<string>();
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    requests.push({
      url: req.url ?? '',
      range: req.headers.range,
      userAgent: req.headers['user-agent'],
    });
    const file = files[path];
    if (file === undefined) {
      res.writeHead(404).end();
      return;
    }
    serve(req, { res, file, first: !seen.has(path) });
    seen.add(path);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    origin,
    requests,
    url: (path) => `${origin}${path}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Deterministic test bytes. */
export function bytes(size: number, seed = 1): Buffer {
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) out[i] = (i * 31 + seed * 17) % 251;
  return out;
}

/** A minimal zip (deflated entries), like an upstream release zip. */
export function makeZip(entries: Readonly<Record<string, Buffer>>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(entries)) {
    const packed = deflateRawSync(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
