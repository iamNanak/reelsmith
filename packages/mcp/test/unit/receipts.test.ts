import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createReceiptDesk,
  receiptReaders,
} from '../../src/adapters/receipts/receipt-desk.adapter.js';
import { createReceiptFetch } from '../../src/adapters/receipts/receipt-http.js';
import { pageReceipt, publicUrl, xReceipt, type Receipt } from '../../src/domain/receipt.js';
import { receiptCardData } from '../../src/domain/receipt-card.js';
import { excerpt } from '../../src/domain/receipt-excerpt.js';
import { robotsAllow } from '../../src/domain/robots-txt.js';
import { pagePictures, pictureType } from '../../src/domain/receipt-pictures.js';
import { fakeHttp, JPEG, type Canned } from '../support/fake-http.js';

const X_EMBED = {
  author_name: 'Vidu',
  html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">Our film earns a theatrical permit &amp; opens nationwide. <a href="https://t.co/abc">pic.twitter.com/abc</a></p>&mdash; Vidu (@ViduStudio) <a href="https://twitter.com/ViduStudio/status/1">March 5, 2026</a></blockquote>',
};

const NEWS_PAGE = `<html><head><title>Ignore me</title>
<meta property="og:site_name" content="Example Times">
<meta property="og:title" content="AI film opens across China">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"First AI-cast film earns a permit","author":{"@type":"Person","name":"Jane Doe"},"datePublished":"2026-03-06T08:00:00Z"}</script>
</head><body>long article</body></html>`;

describe('receipt parsing', () => {
  it('reads an X post from oEmbed: text without links, author with handle, date', () => {
    expect(xReceipt(X_EMBED)).toMatchObject({
      text: 'Our film earns a theatrical permit & opens nationwide.',
      author: 'Vidu @ViduStudio',
      publishedAt: '2026-03-05',
      source: 'X',
    });
  });

  it('reads a news headline from JSON-LD before OpenGraph, and says where each field came from', () => {
    const read = pageReceipt(NEWS_PAGE, 'web');
    expect(read).toMatchObject({
      platform: 'news',
      kind: 'headline',
      text: 'First AI-cast film earns a permit',
      author: 'Jane Doe',
      publishedAt: '2026-03-06',
      source: 'Example Times',
    });
    expect(read?.fields).toMatchObject({
      text: 'JSON-LD headline',
      publishedAt: 'JSON-LD datePublished',
    });
  });

  it('reads a Threads or LinkedIn post from its description, and nothing from an empty page', () => {
    const page =
      '<meta property="og:title" content="Ana (@ana) on Threads"><meta property="og:description" content="Shipping today.">';
    expect(pageReceipt(page, 'threads')).toMatchObject({
      kind: 'post',
      text: 'Shipping today.',
      author: 'Ana (@ana) on Threads',
    });
    expect(pageReceipt('<html></html>', 'web')).toBeUndefined();
  });

  it('refuses links on this computer or the local network', () => {
    for (const bad of [
      'http://localhost:3000/x',
      'http://192.168.1.4/',
      'file:///etc/passwd',
      'http://10.0.0.1',
    ])
      expect(typeof publicUrl(bad)).toBe('string');
    expect(publicUrl('https://x.com/a/status/1')).toBeInstanceOf(URL);
  });

  it('cuts long text at a word with an ellipsis, never rewording it', () => {
    expect(excerpt('one two three four five six', 15)).toBe('one two three…');
    expect(excerpt('short', 15)).toBe('short');
  });

  it('builds card data with the site as the link and the date written out', () => {
    const read = xReceipt(X_EMBED);
    if (read === undefined) throw new Error('no read');
    const url = 'https://x.com/ViduStudio/status/1';
    const receipt = { ...read, platform: 'x', method: 'oembed', url, fetchedAt: 'now' } as const;
    const data = receiptCardData(receipt, 200);
    expect(data).toMatchObject({ kind: 'post', source: 'X', url: 'x.com', date: '5 Mar 2026' });
  });
});

describe('robotsAllow', () => {
  const rules =
    'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: reelsmith\nDisallow: /news/';
  it('uses our own group when there is one, else *, longest rule wins', () => {
    expect(robotsAllow(rules, 'Mozilla/5.0 (compatible; Reelsmith/1)', '/news/a')).toBe(false);
    expect(robotsAllow(rules, 'otherbot', '/private/x')).toBe(false);
    expect(robotsAllow(rules, 'otherbot', '/private/ok/1')).toBe(true);
    expect(robotsAllow('', 'otherbot', '/anything')).toBe(true);
  });
});

describe('receipt pictures', () => {
  it('finds og:image and only a drawable icon, as absolute URLs', () => {
    const page = new URL('https://news.example/a/story');
    const html =
      '<meta name="twitter:image" content="https://img.example/t.jpg"><link rel="shortcut icon" href="/favicon.ico"><link rel="icon" type="image/png" href="icon-32.png">';
    expect(pagePictures(html, page)).toEqual({
      imageUrl: 'https://img.example/t.jpg',
      logoUrl: 'https://news.example/a/icon-32.png',
      fields: { image: 'twitter:image', logo: '<link rel="icon">' },
    });
    expect(pagePictures('<link rel="icon" href="/favicon.ico">', page)).toEqual({ fields: {} });
  });

  it('tells JPEG, PNG and WebP from their first bytes', () => {
    expect(pictureType(JPEG)).toBe('jpg');
    expect(pictureType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe('png');
    expect(pictureType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(pictureType(Buffer.from('<svg/>'))).toBeUndefined();
  });
});

describe('receipt desk (mocked network)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'receipts-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function desk(routes: (url: string) => Canned | Canned[] | undefined, token?: string) {
    const { http, asked } = fakeHttp(routes);
    const fetcher = createReceiptFetch({ http, sleep: () => Promise.resolve(), minIntervalMs: 0 });
    const now = () => new Date('2026-03-07T00:00:00Z');
    const readers = receiptReaders(fetcher.text, token);
    return {
      desk: createReceiptDesk({ readers, recordDir: dir, now, bytes: fetcher.bytes }),
      asked,
    };
  }

  it('reads X through oEmbed and writes a provenance record', async () => {
    const { desk: d, asked } = desk((u) =>
      u.startsWith('https://publish.twitter.com/oembed')
        ? { body: JSON.stringify(X_EMBED) }
        : undefined,
    );
    const got = await d.fetch('https://x.com/ViduStudio/status/1', {});
    expect(got.ok && got.value).toMatchObject({
      platform: 'x',
      method: 'oembed',
      fetchedAt: '2026-03-07T00:00:00.000Z',
    });
    expect(asked[0]).toContain(encodeURIComponent('https://x.com/ViduStudio/status/1'));
    const record = JSON.parse(
      await readFile(got.ok ? (got.value.recordPath ?? '') : '', 'utf8'),
    ) as Record<string, unknown>;
    expect(record).toMatchObject({
      url: 'https://x.com/ViduStudio/status/1',
      platform: 'x',
      method: 'oembed',
    });
  });

  it('reads YouTube oEmbed and Reddit JSON', async () => {
    const { desk: d } = desk((u) => {
      if (u.startsWith('https://www.youtube.com/oembed'))
        return { body: '{"title":"Trailer","author_name":"Studio"}' };
      if (u.endsWith('/comments/abc/post.json'))
        return {
          body: JSON.stringify([
            {
              data: {
                children: [
                  {
                    data: {
                      title: 'It opened',
                      author: 'ann',
                      subreddit_name_prefixed: 'r/movies',
                      created_utc: 1772700000,
                    },
                  },
                ],
              },
            },
          ]),
        };
      return undefined;
    });
    const yt = await d.fetch('https://www.youtube.com/watch?v=1', {});
    expect(yt.ok && yt.value).toMatchObject({
      source: 'YouTube',
      text: 'Trailer',
      author: 'Studio',
    });
    const rd = await d.fetch('https://www.reddit.com/r/movies/comments/abc/post/', {});
    expect(rd.ok && rd.value).toMatchObject({
      source: 'Reddit · r/movies',
      author: 'u/ann',
      method: 'reddit-json',
    });
  });

  it('reads a news page after robots.txt allows it, and refuses when it does not', async () => {
    const { desk: d } = desk((u) => {
      if (u === 'https://news.example/robots.txt')
        return { body: 'User-agent: *\nDisallow: /locked' };
      if (u === 'https://news.example/story') return { body: NEWS_PAGE };
      return undefined;
    });
    const ok = await d.fetch('https://news.example/story', {});
    expect(ok.ok && ok.value).toMatchObject({ platform: 'news', method: 'page-metadata' });
    const no = await d.fetch('https://news.example/locked/story', {});
    expect(!no.ok && no.error.code).toBe('RECEIPT_ROBOTS');
  });

  it('saves the lead picture and a drawable site icon beside the record', async () => {
    const page = NEWS_PAGE.replace(
      '</head>',
      '<meta property="og:image" content="/lead.jpg"><link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="https://cdn.example/touch.png"></head>',
    );
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const { desk: d } = desk((u) => {
      if (u === 'https://news.example/story') return { body: page };
      if (u === 'https://news.example/lead.jpg') return { body: JPEG };
      if (u === 'https://cdn.example/touch.png') return { body: png };
      return undefined;
    });
    const got = await d.fetch('https://news.example/story', {});
    if (!got.ok) throw new Error(got.error.message);
    expect(got.value).toMatchObject({
      imageUrl: 'https://news.example/lead.jpg',
      logoUrl: 'https://cdn.example/touch.png',
      fields: { image: 'og:image', logo: '<link rel="apple-touch-icon">' },
    });
    expect(got.value.image).toMatch(/-image\.jpg$/u);
    expect(got.value.logo).toMatch(/-logo\.png$/u);
    expect(await readFile(got.value.image ?? '')).toEqual(JPEG);
    const record = JSON.parse(await readFile(got.value.recordPath ?? '', 'utf8')) as Receipt;
    expect(record.image).toBe(got.value.image);
    expect(receiptCardData(got.value, 200)).toMatchObject({
      image: got.value.image,
      logo: got.value.logo,
    });
  });

  it('leaves out a picture that is not JPEG, PNG or WebP, and keeps the receipt', async () => {
    const page = NEWS_PAGE.replace(
      '</head>',
      '<meta property="og:image" content="/lead.svg"></head>',
    );
    const { desk: d } = desk((u) => {
      if (u === 'https://news.example/story') return { body: page };
      if (u === 'https://news.example/lead.svg') return { body: '<svg/>' };
      return undefined;
    });
    const got = await d.fetch('https://news.example/story', {});
    expect(got.ok && got.value.image).toBeUndefined();
    expect(got.ok && got.value.text).toBe('First AI-cast film earns a permit');
  });

  it('retries once on a 5xx, then reports the text as unknown', async () => {
    const { desk: d, asked } = desk(() => ({ status: 503 }));
    const got = await d.fetch('https://x.com/a/status/2', {});
    expect(!got.ok && got.error.code).toBe('RECEIPT_UNREACHABLE');
    expect(!got.ok && got.error.hint).toMatch(/UNKNOWN/u);
    expect(asked).toHaveLength(2);
  });

  it('needs a token for Instagram, never reads Discord, and keeps pasted chat names out', async () => {
    const { desk: d, asked } = desk(() => undefined);
    const ig = await d.fetch('https://www.instagram.com/p/abc/', {});
    expect(!ig.ok && ig.error.code).toBe('RECEIPT_NEEDS_TOKEN');
    const dc = await d.fetch('https://discord.com/channels/1/2/3', {});
    expect(!dc.ok && dc.error.code).toBe('RECEIPT_NOT_PUBLIC');
    expect(asked).toEqual([]);
    const chat = await d.pasted({
      platform: 'discord',
      where: 'film-club',
      messages: [{ author: 'someone', text: 'Is it out?' }],
    });
    expect(chat.ok && chat.value).toMatchObject({
      kind: 'chat',
      source: 'Discord · film-club',
      messages: [{ text: 'Is it out?' }],
    });
    expect(chat.ok && chat.value.messages?.[0]?.author).toBeUndefined();
  });

  it('reads Instagram oEmbed when a token is set', async () => {
    const { desk: d } = desk(
      (u) =>
        u.startsWith('https://graph.facebook.com/')
          ? { body: '{"title":"Behind the scenes","author_name":"studio"}' }
          : undefined,
      'token',
    );
    const got = await d.fetch('https://www.instagram.com/p/abc/', {});
    expect(got.ok && got.value).toMatchObject({ platform: 'instagram', text: 'Behind the scenes' });
  });
});
