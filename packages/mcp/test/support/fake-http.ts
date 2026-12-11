import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import type { HttpClient } from '@reelsmith/platform';
import { err, ok } from '@reelsmith/schema';

/** A canned answer: a body (status 200) or an HTTP status that fails the request. */
export type Canned =
  { readonly body: Buffer | string; readonly length?: number } | { readonly status: number };

/** An HttpClient that answers from `routes` by URL prefix, recording every URL asked for. */
export function fakeHttp(routes: (url: string) => Canned | Canned[] | undefined) {
  const asked: string[] = [];
  const seen = new Map<string, number>();
  const http: HttpClient = {
    get(url) {
      asked.push(url);
      const n = seen.get(url) ?? 0;
      seen.set(url, n + 1);
      const routed = routes(url);
      const answer = Array.isArray(routed) ? routed[Math.min(n, routed.length - 1)] : routed;
      if (answer === undefined)
        return Promise.resolve(err({ kind: 'network', reason: `ENOTFOUND ${url}` }));
      if ('status' in answer)
        return Promise.resolve(
          err({ kind: 'http', reason: `HTTP ${String(answer.status)} from ${url}` }),
        );
      const bytes = typeof answer.body === 'string' ? Buffer.from(answer.body) : answer.body;
      const body = Readable.from([bytes]) as unknown as IncomingMessage;
      Object.assign(body, { headers: { 'content-length': String(answer.length ?? bytes.length) } });
      return Promise.resolve(ok({ body, start: 0 }));
    },
  };
  return { http, asked };
}

/** The first bytes of a JPEG, enough for pictureType. */
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

export function openverseItem(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `Picture ${id.slice(0, 4)}`,
    url: `https://pics.example/${id}.jpg`,
    creator: 'Someone',
    license: 'cc0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    foreign_landing_url: `https://pics.example/page/${id}`,
    provider: 'flickr',
    width: 1024,
    height: 683,
    filetype: 'jpg',
    ...extra,
  };
}

export const uuid = (n: number) => `${String(n).repeat(8).slice(0, 8)}-0000-4000-8000-000000000000`;
