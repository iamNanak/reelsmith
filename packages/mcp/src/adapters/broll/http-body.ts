import type { Readable } from 'node:stream';
import type { HttpClient } from '@reelsmith/platform';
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

/** Reads a whole body, giving up past `maxBytes` (a server can lie about its length). */
export function readCapped(body: Readable, maxBytes: number): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    body.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        body.destroy();
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    });
    body.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    body.on('error', reject);
  });
}

export interface CappedGet {
  readonly http: HttpClient;
  readonly url: string;
  readonly maxBytes: number;
  readonly signal?: AbortSignal | undefined;
}

/** GET a URL into memory. BROLL_SEARCH_FAILED (network, HTTP), BROLL_TOO_BIG or ABORTED. */
export async function getCapped(req: CappedGet): Promise<Result<Buffer, EngineError>> {
  const res = await req.http.get(req.url, { from: 0, signal: req.signal });
  if (!res.ok) {
    if (res.error.kind === 'aborted') return err(engineError('ABORTED', 'The search was stopped.'));
    return err(
      engineError(
        'BROLL_SEARCH_FAILED',
        `Could not reach ${new URL(req.url).host}: ${res.error.reason}.`,
        'Check the internet connection, wait a minute (rate limit) and try again, or use pictures from your own B-roll folder.',
      ),
    );
  }
  const declared = Number(res.value.body.headers['content-length'] ?? 0);
  const body = declared > req.maxBytes ? undefined : await readCapped(res.value.body, req.maxBytes);
  if (body === undefined) {
    res.value.body.destroy();
    const mb = String(Math.round(req.maxBytes / 1e6));
    return err(engineError('BROLL_TOO_BIG', `The file is over ${mb} MB.`, 'Pick another picture.'));
  }
  return ok(body);
}
