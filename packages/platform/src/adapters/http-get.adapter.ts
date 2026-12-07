import { Agent as HttpAgent, get as httpGet, type IncomingMessage } from 'node:http';
import { Agent as HttpsAgent, get as httpsGet } from 'node:https';
import { err, ok, type Result } from '@reelsmith/schema';

/**
 * One HTTP GET with redirects, a byte range for resuming, an idle timeout and the user's
 * proxy (HTTPS_PROXY / HTTP_PROXY / NO_PROXY, through Node's built-in agent support). Sends a
 * generic User-Agent and nothing else about the user.
 */
export interface HttpClient {
  get(url: string, options: GetOptions): Promise<Result<GetResponse, HttpFailure>>;
}

export interface GetOptions {
  /** Ask for bytes from here on (resume); 0 for the whole file. */
  readonly from: number;
  readonly signal?: AbortSignal | undefined;
}

export interface GetResponse {
  readonly body: IncomingMessage;
  /** Where the body starts: `from` when the server honoured the range, else 0. */
  readonly start: number;
}

export interface HttpFailure {
  readonly kind: 'network' | 'http' | 'aborted';
  readonly reason: string;
}

export interface HttpClientOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly userAgent?: string;
  /** No bytes for this long fails the request (default 30 s). */
  readonly idleMs?: number;
}

export const ASSET_USER_AGENT = 'reelsmith-assets/1';
const MAX_REDIRECTS = 8;
const REDIRECT = new Set([301, 302, 303, 307, 308]);

interface Agents {
  readonly http: HttpAgent;
  readonly https: HttpsAgent;
}

/** Node 22.21+ agents read proxy settings from `proxyEnv`; older types do not know the field. */
function agents(env: Readonly<Record<string, string | undefined>>): Agents {
  const options = { keepAlive: false, proxyEnv: { ...env } } as ConstructorParameters<
    typeof HttpAgent
  >[0];
  return { http: new HttpAgent(options), https: new HttpsAgent(options) };
}

function request(url: URL, headers: Record<string, string>, ctx: RequestContext) {
  return new Promise<Result<IncomingMessage, HttpFailure>>((resolve) => {
    const secure = url.protocol === 'https:';
    const send = secure ? httpsGet : httpGet;
    const agent = secure ? ctx.agents.https : ctx.agents.http;
    const req = send(url, { headers, agent, signal: ctx.signal }, (res) => {
      resolve(ok(res));
    });
    req.setTimeout(ctx.idleMs, () =>
      req.destroy(new Error(`no response in ${String(ctx.idleMs / 1000)} s`)),
    );
    req.on('error', (error) => {
      resolve(err(failure(error, ctx.signal)));
    });
  });
}

interface RequestContext {
  readonly agents: Agents;
  readonly idleMs: number;
  readonly signal?: AbortSignal | undefined;
}

function failure(error: Error, signal: AbortSignal | undefined): HttpFailure {
  if (signal?.aborted === true) return { kind: 'aborted', reason: 'aborted' };
  const code = (error as NodeJS.ErrnoException).code;
  return {
    kind: 'network',
    reason: code === undefined ? error.message : `${code} ${error.message}`,
  };
}

/** The response's start offset, or undefined when it is not what was asked for. */
function startOf(res: IncomingMessage, from: number): number | undefined {
  if (res.statusCode === 200) return 0;
  if (res.statusCode !== 206) return undefined;
  const match = /^bytes (\d+)-/.exec(res.headers['content-range'] ?? '');
  return match !== null && Number(match[1]) === from ? from : undefined;
}

function nextUrl(res: IncomingMessage, current: URL): Result<URL, HttpFailure> {
  const next = new URL(res.headers.location ?? '', current);
  if (current.protocol === 'https:' && next.protocol !== 'https:') {
    return err({ kind: 'http', reason: `refused a redirect from HTTPS to ${next.protocol}` });
  }
  return ok(next);
}

async function follow(url: string, options: GetOptions, ctx: RequestContext & { ua: string }) {
  let current = new URL(url);
  const headers: Record<string, string> = { 'user-agent': ctx.ua, accept: '*/*' };
  if (options.from > 0) headers.range = `bytes=${String(options.from)}-`;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await request(current, headers, ctx);
    if (!res.ok || !REDIRECT.has(res.value.statusCode ?? 0)) return res;
    res.value.resume();
    const next = nextUrl(res.value, current);
    if (!next.ok) return next;
    current = next.value;
  }
  return err<HttpFailure>({ kind: 'http', reason: 'too many redirects' });
}

export function createNodeHttpClient(options: HttpClientOptions = {}): HttpClient {
  const ctx = {
    agents: agents(options.env ?? process.env),
    idleMs: options.idleMs ?? 30_000,
    ua: options.userAgent ?? ASSET_USER_AGENT,
  };
  return {
    async get(url, getOptions) {
      const res = await follow(url, getOptions, { ...ctx, signal: getOptions.signal });
      if (!res.ok) return res;
      const start = startOf(res.value, getOptions.from);
      if (start !== undefined) return ok({ body: res.value, start });
      res.value.resume();
      return err({ kind: 'http', reason: `HTTP ${String(res.value.statusCode)} from ${url}` });
    },
  };
}
