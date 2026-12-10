import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HttpClient } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { platformOf, publicUrl, type Receipt } from '../../domain/receipt.js';
import type { PastedChat, PlatformReader, ReceiptSource } from '../../ports/receipt-source.port.js';
import { pageReader } from './page-reader.js';
import {
  discordReader,
  instagramReader,
  redditReader,
  xReader,
  youtubeReader,
} from './platform-readers.js';
import { createReceiptFetch, type GetBytes, type GetText } from './receipt-http.js';
import { withPictures } from './receipt-pictures.js';

export interface ReceiptDeskOptions {
  readonly readers: readonly PlatformReader[];
  /** Provenance records go here as `<platform>-<hash>.json`. */
  readonly recordDir: string;
  readonly now?: () => Date;
  /** Downloads the lead picture and site icon a page names; without it none are saved. */
  readonly bytes?: GetBytes;
}

function badUrl(why: string): Result<never, EngineError> {
  return err(
    engineError(
      'RECEIPT_BAD_URL',
      `That link cannot be read: ${why}.`,
      'Pass the public https link of the post or story.',
    ),
  );
}

function recordStem(receipt: Receipt): string {
  const key = createHash('sha256')
    .update(receipt.url + JSON.stringify(receipt.messages ?? ''))
    .digest('hex');
  return `${receipt.platform}-${key.slice(0, 12)}`;
}

async function saveRecord(dir: string, receipt: Receipt): Promise<Receipt> {
  const path = join(dir, `${recordStem(receipt)}.json`);
  const record = {
    ...receipt,
    recordPath: path,
    provenance: 'public metadata or embed; text quoted as fetched',
  };
  await mkdir(dir, { recursive: true });
  await writeFile(`${path}.part`, `${JSON.stringify(record, null, 2)}\n`);
  await rename(`${path}.part`, path);
  return { ...receipt, recordPath: path };
}

function pastedReceipt(chat: PastedChat, at: string): Receipt {
  const messages = chat.messages.map((m) => ({
    ...(chat.showNames === true && m.author !== undefined ? { author: m.author } : {}),
    text: m.text,
  }));
  const names = chat.showNames === true ? 'shown as given' : 'left out (privacy default)';
  return {
    platform: 'discord',
    kind: 'chat',
    url: `pasted:discord/${encodeURIComponent(chat.where ?? 'chat')}`,
    source: chat.where === undefined ? 'Discord' : `Discord · ${chat.where}`,
    messages,
    method: 'pasted',
    fields: { messages: 'pasted by the user', authors: names },
    fetchedAt: at,
  };
}

/** One desk over the platform readers: picks the reader by URL and records every receipt. */
export function createReceiptDesk(options: ReceiptDeskOptions): ReceiptSource {
  const now = options.now ?? (() => new Date());
  const readerFor = (url: URL) => options.readers.find((r) => r.handles(url));
  return {
    platformFor(raw) {
      const url = publicUrl(raw);
      return typeof url === 'string'
        ? badUrl(url)
        : ok(readerFor(url)?.platform ?? platformOf(url));
    },
    async fetch(raw, { signal }) {
      const url = publicUrl(raw);
      if (typeof url === 'string') return badUrl(url);
      const reader = readerFor(url);
      if (reader === undefined) return badUrl('no reader for this site');
      const read = await reader.read(url, { signal });
      if (!read.ok) return read;
      const receipt: Receipt = { ...read.value, fetchedAt: now().toISOString() };
      const pictured =
        options.bytes === undefined
          ? receipt
          : await withPictures(receipt, {
              bytes: options.bytes,
              dir: options.recordDir,
              stem: recordStem(receipt),
              signal,
            });
      return ok(await saveRecord(options.recordDir, pictured));
    },
    async pasted(chat) {
      if (chat.messages.length === 0)
        return err(engineError('RECEIPT_NO_TEXT', 'The pasted chat has no messages.'));
      return ok(await saveRecord(options.recordDir, pastedReceipt(chat, now().toISOString())));
    },
  };
}

/** Every platform reader, in the order the desk asks them; the page reader takes the rest. */
export function receiptReaders(get: GetText, metaToken: string | undefined): PlatformReader[] {
  return [
    xReader(get),
    youtubeReader(get),
    redditReader(get),
    instagramReader(get, metaToken),
    discordReader(),
    pageReader(get, ['web', 'threads', 'linkedin', 'reddit']),
  ];
}

/** The real desk: public HTTP with a generic user agent, records under `recordDir`. */
export function createRealReceiptDesk(req: {
  readonly http: HttpClient;
  readonly recordDir: string;
  readonly metaToken?: string | undefined;
}): ReceiptSource {
  const { text, bytes } = createReceiptFetch({ http: req.http });
  return createReceiptDesk({
    readers: receiptReaders(text, req.metaToken),
    recordDir: req.recordDir,
    bytes,
  });
}
