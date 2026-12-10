import type { Readable } from 'node:stream';
import type { HttpClient } from '@reelsmith/platform';
import { withDeadline } from './deadline.js';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/** Picture formats a `photo` visual can show, by their first bytes. */
export function pictureType(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | undefined {
  const ascii = (from: number, to: number) =>
    Buffer.from(bytes.subarray(from, to)).toString('latin1');
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (ascii(1, 4) === 'PNG' && bytes[0] === 0x89) return 'png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return undefined;
}

type Read = Buffer | 'too-big' | 'stopped';

/** Reads a whole body, giving up past `maxBytes` (a server can lie about its length) or on abort. */
function readCapped(body: Readable, maxBytes: number, signal: AbortSignal): Promise<Read> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stop = (why: Read) => {
      body.destroy();
      resolve(why);
    };
    const onAbort = () => {
      stop('stopped');
    };
    signal.addEventListener('abort', onAbort, { once: true });
    body.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) stop('too-big');
      else chunks.push(chunk);
    });
    body.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    body.on('error', (error) => {
      if (signal.aborted) resolve('stopped');
      else reject(error);
    });
  });
}

export interface CappedGet {
  readonly http: HttpClient;
  readonly url: string;
  readonly maxBytes: number;
  readonly signal?: AbortSignal | undefined;
  /** One slow server never holds up the rest (default 12 s). */
  readonly timeoutMs?: number;
}

function failed(req: CappedGet, reason: string): Result<never, EngineError> {
  if (req.signal?.aborted === true) return err(engineError('ABORTED', 'The search was stopped.'));
  return err(
    engineError(
      'BROLL_SEARCH_FAILED',
      `Could not reach ${new URL(req.url).host}: ${reason}.`,
      'Check the internet connection, wait a minute (rate limit) and try again, or use pictures from your own B-roll folder.',
    ),
  );
}

/** GET a URL into memory. BROLL_SEARCH_FAILED (network, HTTP, slow), BROLL_TOO_BIG or ABORTED. */
export async function getCapped(req: CappedGet): Promise<Result<Buffer, EngineError>> {
  const timeoutMs = req.timeoutMs ?? 12_000;
  const slow = `no answer in ${String(timeoutMs / 1000)} s`;
  return withDeadline(req.signal, timeoutMs, async (signal) => {
    const res = await req.http.get(req.url, { from: 0, signal });
    if (!res.ok) return failed(req, res.error.kind === 'aborted' ? slow : res.error.reason);
    const declared = Number(res.value.body.headers['content-length'] ?? 0);
    const body =
      declared > req.maxBytes ? 'too-big' : await readCapped(res.value.body, req.maxBytes, signal);
    if (body === 'stopped') return failed(req, slow);
    if (body === 'too-big') {
      res.value.body.destroy();
      const mb = String(Math.round(req.maxBytes / 1e6));
      return err(
        engineError('BROLL_TOO_BIG', `The file is over ${mb} MB.`, 'Pick another picture.'),
      );
    }
    return ok(body);
  });
}
