import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isoDay, xReceipt, type Receipt, type ReceiptRead } from '../../domain/receipt.js';
import type { PlatformReader } from '../../ports/receipt-source.port.js';
import { parseJsonBody, type GetText } from './receipt-http.js';

type Read = Result<Omit<Receipt, 'fetchedAt' | 'recordPath'>, EngineError>;

const host = (pattern: RegExp) => (url: URL) => pattern.test(url.hostname.toLowerCase());

function noText(url: URL, what: string): Read {
  return err(
    engineError(
      'RECEIPT_NO_TEXT',
      `${url.host} gave no ${what} for this link.`,
      'Check the link is a public post, or ask the user for the exact words.',
    ),
  );
}

async function json(get: GetText, api: string, signal?: AbortSignal) {
  const body = await get(api, signal);
  return body.ok ? parseJsonBody(body.value, api) : body;
}

function done(url: URL, read: ReceiptRead, how: Pick<Receipt, 'platform' | 'method'>): Read {
  return ok({ ...read, ...how, url: url.toString() });
}

/** X (Twitter) posts through the public oEmbed endpoint: no key, no login. */
export function xReader(get: GetText): PlatformReader {
  return {
    platform: 'x',
    handles: host(/(^|\.)(x|twitter)\.com$/u),
    async read(url, { signal }) {
      const api = `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(url.toString())}`;
      const body = await json(get, api, signal);
      if (!body.ok) return body;
      const read = xReceipt(body.value as Record<string, unknown>);
      return read === undefined
        ? noText(url, 'post text')
        : done(url, read, { platform: 'x', method: 'oembed' });
    },
  };
}

function field(value: unknown, key: string): string | undefined {
  const raw = (value as Record<string, unknown> | null)?.[key];
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
}

/** YouTube videos through the public oEmbed endpoint: the title and channel (no date there). */
export function youtubeReader(get: GetText): PlatformReader {
  return {
    platform: 'youtube',
    handles: host(/(^|\.)(youtube\.com|youtu\.be)$/u),
    async read(url, { signal }) {
      const api = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.toString())}`;
      const body = await json(get, api, signal);
      if (!body.ok) return body;
      const text = field(body.value, 'title');
      if (text === undefined) return noText(url, 'title');
      const author = field(body.value, 'author_name');
      const thumb = field(body.value, 'thumbnail_url');
      const read: ReceiptRead = {
        kind: 'post',
        source: 'YouTube',
        text,
        ...(author === undefined ? {} : { author }),
        ...(thumb === undefined ? {} : { imageUrl: thumb }),
        fields: {
          text: 'oEmbed title',
          ...(author ? { author: 'oEmbed author_name' } : {}),
          ...(thumb ? { image: 'oEmbed thumbnail_url' } : {}),
        },
      };
      return done(url, read, { platform: 'youtube', method: 'oembed' });
    },
  };
}

function redditPost(value: unknown): Record<string, unknown> | undefined {
  const listing = Array.isArray(value)
    ? (value[0] as Record<string, unknown> | undefined)
    : undefined;
  const data = listing?.['data'] as { children?: { data?: Record<string, unknown> }[] } | undefined;
  return data?.children?.[0]?.data;
}

function redditRead(post: Record<string, unknown>): ReceiptRead | undefined {
  const text = field(post, 'title');
  if (text === undefined) return undefined;
  const author = field(post, 'author');
  const sub = field(post, 'subreddit_name_prefixed');
  const created = post['created_utc'];
  const date =
    typeof created === 'number' ? isoDay(new Date(created * 1000).toISOString()) : undefined;
  return {
    kind: 'post',
    source: sub === undefined ? 'Reddit' : `Reddit · ${sub}`,
    text,
    ...(author === undefined ? {} : { author: `u/${author}` }),
    ...(date === undefined ? {} : { publishedAt: date }),
    fields: {
      text: 'title',
      author: 'author',
      source: 'subreddit_name_prefixed',
      publishedAt: 'created_utc',
    },
  };
}

/** Reddit posts through the public `.json` of the post page. */
export function redditReader(get: GetText): PlatformReader {
  return {
    platform: 'reddit',
    handles: (url) => host(/(^|\.)reddit\.com$/u)(url) && /\/comments\//u.test(url.pathname),
    async read(url, { signal }) {
      const api = `https://www.reddit.com${url.pathname.replace(/\/?$/u, '')}.json`;
      const body = await json(get, api, signal);
      if (!body.ok) return body;
      const post = redditPost(body.value);
      const read = post === undefined ? undefined : redditRead(post);
      return read === undefined
        ? noText(url, 'post')
        : done(url, read, { platform: 'reddit', method: 'reddit-json' });
    },
  };
}

/** Instagram through Meta's oEmbed, which needs an app token; without one it says so. */
export function instagramReader(get: GetText, token: string | undefined): PlatformReader {
  return {
    platform: 'instagram',
    handles: host(/(^|\.)instagram\.com$/u),
    async read(url, { signal }) {
      if (token === undefined)
        return err(
          engineError(
            'RECEIPT_NEEDS_TOKEN',
            'Instagram posts can only be read with a Meta app token (oEmbed).',
            'Set REELSMITH_META_TOKEN, or ask the user for a screenshot in their B-roll folder.',
          ),
        );
      const api = `https://graph.facebook.com/v21.0/instagram_oembed?omitscript=true&url=${encodeURIComponent(url.toString())}&access_token=${encodeURIComponent(token)}`;
      const body = await json(get, api, signal);
      if (!body.ok) return body;
      const text = field(body.value, 'title');
      if (text === undefined) return noText(url, 'caption');
      const author = field(body.value, 'author_name');
      const read: ReceiptRead = {
        kind: 'post',
        source: 'Instagram',
        text,
        ...(author ? { author } : {}),
        fields: { text: 'oEmbed title', author: 'oEmbed author_name' },
      };
      return done(url, read, { platform: 'instagram', method: 'oembed' });
    },
  };
}

/** Discord has no public pages: a link is never fetched. */
export function discordReader(): PlatformReader {
  return {
    platform: 'discord',
    handles: host(/(^|\.)(discord\.com|discord\.gg|discordapp\.com)$/u),
    read: () =>
      Promise.resolve(
        err(
          engineError(
            'RECEIPT_NOT_PUBLIC',
            'Discord servers are private; Reelsmith never reads them.',
            'Ask the user to paste the messages (source_broll chat) or drop a screenshot in their B-roll folder.',
          ),
        ),
      ),
  };
}
