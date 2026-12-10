import type { HttpClient } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { getCapped } from '../broll/http-body.js';

/** A generic agent token, no user details; robots.txt groups for "reelsmith" apply to it. */
export const RECEIPT_USER_AGENT = 'Mozilla/5.0 (compatible; Reelsmith/1)';
const MAX_BYTES = 3_000_000;
/** Calls to one host start at least this far apart. */
const MIN_INTERVAL_MS = 1_000;
const RETRY_AFTER_MS = 1_500;
const TIMEOUT_MS = 15_000;

export interface ReceiptHttpOptions {
  readonly http: HttpClient;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly minIntervalMs?: number;
}

export type GetText = (url: string, signal?: AbortSignal) => Promise<Result<string, EngineError>>;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function unreachable(url: string, error: EngineError): EngineError {
  if (error.code === 'ABORTED') return error;
  return engineError(
    'RECEIPT_UNREACHABLE',
    `Could not read ${new URL(url).host}: ${error.message}`,
    'The text is UNKNOWN: ask the user for the exact words (or a screenshot in their B-roll folder), or skip this beat.',
  );
}

/** GET as text, calls to one host spaced out, with one retry on a 5xx or a rate limit. */
export function createReceiptHttp(options: ReceiptHttpOptions): GetText {
  const sleep = options.sleep ?? realSleep;
  const gap = options.minIntervalMs ?? MIN_INTERVAL_MS;
  const nextSlot = new Map<string, number>();
  const once = async (url: string, signal?: AbortSignal) => {
    const host = new URL(url).host;
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(host) ?? 0);
    nextSlot.set(host, slot + gap);
    if (slot > now) await sleep(slot - now);
    return getCapped({
      http: options.http,
      url,
      maxBytes: MAX_BYTES,
      signal,
      timeoutMs: TIMEOUT_MS,
    });
  };
  return async (url, signal) => {
    let got = await once(url, signal);
    if (!got.ok && /HTTP (?:5\d\d|429)/u.test(got.error.message)) {
      await sleep(RETRY_AFTER_MS);
      got = await once(url, signal);
    }
    return got.ok ? ok(got.value.toString('utf8')) : err(unreachable(url, got.error));
  };
}

/** Parsed JSON, or RECEIPT_NO_TEXT when the body is not JSON. */
export function parseJsonBody(text: string, url: string): Result<unknown, EngineError> {
  try {
    return ok(JSON.parse(text) as unknown);
  } catch {
    return err(engineError('RECEIPT_NO_TEXT', `${new URL(url).host} did not answer with JSON.`));
  }
}
