import { jsonLd, ldText, ldTypes, metaTags, pageTitle, plainText } from './receipt-html.js';
import { pagePassages } from './receipt-passages.js';

/** Where a public post or page lives; news and blog are told apart by the page's own JSON-LD. */
export type ReceiptPlatform =
  | 'x'
  | 'instagram'
  | 'youtube'
  | 'reddit'
  | 'threads'
  | 'linkedin'
  | 'discord'
  | 'news'
  | 'blog'
  | 'web';

/** How the text was read: an official embed API, Reddit's public JSON, page metadata, or pasted by the user. */
type ReceiptMethod = 'oembed' | 'reddit-json' | 'page-metadata' | 'pasted';

export interface ReceiptMessage {
  /** Absent: the name is not shown (other people in a chat stay anonymous by default). */
  readonly author?: string;
  readonly text: string;
}

/** A real public post, headline or chat, with where every field came from. Text is never written by us. */
export interface Receipt {
  readonly platform: ReceiptPlatform;
  readonly kind: 'post' | 'headline' | 'chat';
  readonly url: string;
  /** Site or platform name: "X", "Reuters", "Reddit · r/movies". */
  readonly source: string;
  readonly author?: string;
  readonly text?: string;
  readonly messages?: readonly ReceiptMessage[];
  /** The story's paragraphs as published, lead first (headlines only): where a card's excerpt comes from. */
  readonly passages?: readonly string[];
  /** `YYYY-MM-DD` when the source gives a date. */
  readonly publishedAt?: string;
  readonly method: ReceiptMethod;
  /** Field → where it was read (`text: og:title`, `publishedAt: JSON-LD datePublished`). */
  readonly fields: Readonly<Record<string, string>>;
  readonly fetchedAt: string;
  /** The provenance record on disk. */
  readonly recordPath?: string;
  /** The page's lead picture (og:image) and site icon, as published. */
  readonly imageUrl?: string;
  readonly logoUrl?: string;
  /** Those pictures saved beside the record (JPEG, PNG or WebP only). */
  readonly image?: string;
  readonly logo?: string;
}

/** What a fetch read, before the platform, time and record are added. */
export type ReceiptRead = Omit<
  Receipt,
  'url' | 'fetchedAt' | 'recordPath' | 'method' | 'platform' | 'image' | 'logo'
>;

const HOSTS: readonly (readonly [RegExp, ReceiptPlatform])[] = [
  [/(^|\.)(x|twitter)\.com$/u, 'x'],
  [/(^|\.)instagram\.com$/u, 'instagram'],
  [/(^|\.)(youtube\.com|youtu\.be)$/u, 'youtube'],
  [/(^|\.)reddit\.com$/u, 'reddit'],
  [/(^|\.)threads\.(net|com)$/u, 'threads'],
  [/(^|\.)linkedin\.com$/u, 'linkedin'],
  [/(^|\.)(discord\.com|discord\.gg|discordapp\.com)$/u, 'discord'],
];

/** The platform a URL belongs to; any other site is `web` until its page says news or blog. */
export function platformOf(url: URL): ReceiptPlatform {
  const host = url.hostname.toLowerCase();
  return HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? 'web';
}

const PRIVATE_V4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u;

/** A public http(s) URL, or why not: never this computer, the local network or another scheme. */
export function publicUrl(raw: string): URL | string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return 'not a URL';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'only http and https links';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  const local = host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost');
  if (local || PRIVATE_V4.test(host) || host === '::1' || /^f[cd]/u.test(host))
    return 'a link on this computer or the local network';
  return url;
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** `YYYY-MM-DD` for a date the source wrote (its own calendar day), or undefined when it does not parse. */
export function isoDay(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const iso = /^(\d{4}-\d{2}-\d{2})/u.exec(text.trim())?.[1];
  if (iso !== undefined) return iso;
  const time = Date.parse(`${text} UTC`);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().slice(0, 10);
}

/** "5 Mar 2026" for `2026-03-05`. */
export function shownDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d)} ${MONTHS[(m ?? 1) - 1] ?? ''} ${String(y)}`;
}

const ARTICLE = /Article|Posting|Report/u;

function articleLd(html: string) {
  return jsonLd(html).find((o) => ldTypes(o).some((t) => ARTICLE.test(t)));
}

type Found = readonly [string | undefined, string];

/** The first value found, with where it was read. */
function pick(found: readonly Found[]): Found {
  return found.find(([value]) => value !== undefined) ?? [undefined, ''];
}

interface PageFacts {
  readonly meta: ReadonlyMap<string, string>;
  readonly ld: ReturnType<typeof articleLd>;
  readonly html: string;
  readonly post: boolean;
}

function textOf({ meta, ld, html, post }: PageFacts): Found {
  if (post)
    return pick([
      [meta.get('og:description'), 'og:description'],
      [meta.get('description'), 'meta description'],
    ]);
  return pick([
    [ldText(ld?.['headline']), 'JSON-LD headline'],
    [meta.get('og:title'), 'og:title'],
    [meta.get('twitter:title'), 'twitter:title'],
    [pageTitle(html), '<title>'],
  ]);
}

function authorOf({ meta, ld, post }: PageFacts): Found {
  const [author, from] = pick([
    [ldText(ld?.['author']), 'JSON-LD author'],
    [meta.get('author'), 'meta author'],
    [post ? meta.get('og:title') : undefined, 'og:title'],
  ]);
  // Some sites put a profile link where the name goes.
  return author !== undefined && /^https?:/u.test(author) ? [undefined, ''] : [author, from];
}

function platformFrom(hint: ReceiptPlatform, ld: PageFacts['ld']): ReceiptPlatform {
  if (hint !== 'web') return hint;
  const types = ld === undefined ? [] : ldTypes(ld);
  if (types.some((t) => /News/u.test(t))) return 'news';
  return types.some((t) => /Blog/u.test(t)) ? 'blog' : 'web';
}

/** The found values and, under `fields`, where each was read. */
function withFields(found: Readonly<Record<string, Found>>) {
  const values: Record<string, string> = {};
  const fields: Record<string, string> = {};
  for (const [key, [value, from]] of Object.entries(found)) {
    if (value === undefined) continue;
    values[key] = value;
    fields[key] = from;
  }
  return { values, fields };
}

/** A headline's story paragraphs, with where they were read added to `fields`. */
function storyOf(html: string, post: boolean, fields: Record<string, string>) {
  const story = post ? undefined : pagePassages(html);
  if (story === undefined) return { fields };
  return { passages: story.passages, fields: { ...fields, passages: story.from } };
}

/**
 * A news story, blog post or public post from its page metadata (OpenGraph, Twitter card,
 * JSON-LD), so it works even behind a login wall and never copies the page layout.
 * Undefined when the page names no headline or text.
 */
export function pageReceipt(
  html: string,
  hint: ReceiptPlatform,
): (ReceiptRead & { platform: ReceiptPlatform }) | undefined {
  const facts: PageFacts = {
    meta: metaTags(html),
    ld: articleLd(html),
    html,
    post: hint === 'threads' || hint === 'linkedin',
  };
  const text = textOf(facts);
  if (text[0] === undefined) return undefined;
  const { values, fields } = withFields({
    text,
    author: authorOf(facts),
    publishedAt: pick([
      [isoDay(ldText(facts.ld?.['datePublished'])), 'JSON-LD datePublished'],
      [isoDay(facts.meta.get('article:published_time')), 'article:published_time'],
    ]),
    source: pick([
      [facts.meta.get('og:site_name'), 'og:site_name'],
      [ldText(facts.ld?.['publisher']), 'JSON-LD publisher'],
    ]),
  });
  const { author, publishedAt } = values;
  return {
    platform: platformFrom(hint, facts.ld),
    kind: facts.post ? 'post' : 'headline',
    source: values['source'] ?? '',
    text: text[0],
    ...(author === undefined ? {} : { author }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...storyOf(html, facts.post, fields),
  };
}

const EMBED_LINK = /\s*(?:https?:\/\/t\.co\/\S+|pic\.twitter\.com\/\S+)/gu;

function embedText(html: string): string {
  const body = /<p[^>]*>([\s\S]*?)<\/p>/iu.exec(html)?.[1] ?? '';
  return plainText(body).replace(EMBED_LINK, '').trim();
}

function embedAuthor(html: string, name: unknown): string | undefined {
  const handle = /\(@(\w{1,15})\)/u.exec(plainText(html))?.[1];
  const shown = typeof name === 'string' ? name : '';
  if (handle === undefined) return shown === '' ? undefined : shown;
  return `${shown} @${handle}`.trim();
}

/** A post from X's public oEmbed: the text, "Name (@handle)" and the date link of its blockquote. */
export function xReceipt(embed: {
  author_name?: unknown;
  html?: unknown;
}): ReceiptRead | undefined {
  const html = typeof embed.html === 'string' ? embed.html : '';
  const text = embedText(html);
  if (text === '') return undefined;
  const { values, fields } = withFields({
    author: [embedAuthor(html, embed.author_name), 'oEmbed author_name and html'],
    publishedAt: [
      isoDay([...html.matchAll(/<a[^>]*>([^<]*)<\/a>/giu)].at(-1)?.[1]),
      'oEmbed html date link',
    ],
  });
  return {
    kind: 'post',
    source: 'X',
    text,
    ...values,
    fields: { text: 'oEmbed html <p> (t.co and pic links left out)', ...fields },
  };
}
