import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { pageReceipt, platformOf, type ReceiptPlatform } from '../../domain/receipt.js';
import { pagePictures } from '../../domain/receipt-pictures.js';
import { robotsAllow } from '../../domain/robots-txt.js';
import type { PlatformReader } from '../../ports/receipt-source.port.js';
import { RECEIPT_USER_AGENT, type GetText } from './receipt-http.js';

/** robots.txt per host for this run; a missing or unreadable file allows everything. */
function robotsCache(get: GetText) {
  const seen = new Map<string, Promise<string>>();
  return (url: URL, signal?: AbortSignal) => {
    const key = url.origin;
    let text = seen.get(key);
    if (text === undefined) {
      text = get(`${url.origin}/robots.txt`, signal).then((r) => (r.ok ? r.value : ''));
      seen.set(key, text);
    }
    return text;
  };
}

function blocked(url: URL): Result<never, EngineError> {
  return err(
    engineError(
      'RECEIPT_ROBOTS',
      `${url.host}'s robots.txt does not allow reading ${url.pathname}.`,
      'Use another source for this claim (an X post, another outlet), or ask the user for the exact words.',
    ),
  );
}

/**
 * News stories, blog posts, Threads and LinkedIn posts, and any other public page: its
 * OpenGraph, Twitter-card and JSON-LD metadata only (works behind most login walls, copies no
 * layout). robots.txt is checked first.
 */
export function pageReader(get: GetText, platforms: readonly ReceiptPlatform[]): PlatformReader {
  const robots = robotsCache(get);
  return {
    platform: platforms[0] ?? 'web',
    handles: (url) => platforms.includes(platformOf(url)),
    async read(url, { signal }) {
      const rules = await robots(url, signal);
      if (!robotsAllow(rules, RECEIPT_USER_AGENT, `${url.pathname}${url.search}`))
        return blocked(url);
      const html = await get(url.toString(), signal);
      if (!html.ok) return html;
      const read = pageReceipt(html.value, platformOf(url));
      if (read === undefined)
        return err(
          engineError(
            'RECEIPT_NO_TEXT',
            `${url.host} names no headline or text for this page.`,
            'Ask the user for the exact words, or skip this beat.',
          ),
        );
      const pictures = pagePictures(html.value, url);
      const fields = { ...read.fields, ...pictures.fields };
      return ok({ ...read, ...pictures, fields, method: 'page-metadata', url: url.toString() });
    },
  };
}
