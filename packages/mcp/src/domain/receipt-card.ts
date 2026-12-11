import { shownDay, type Receipt, type ReceiptMessage } from './receipt.js';
import { excerpt, pickExcerpt } from './receipt-excerpt.js';

/** viz receipt-card limits. */
const SOURCE_CHARS = 30;
const AUTHOR_CHARS = 40;
const MESSAGE_CHARS = 140;
const MAX_MESSAGES = 4;
const EXCERPT_CHARS = 200;

/** The link as shown on the card: the site only ("reuters.com"); the full URL stays in the record. */
function shownLink(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, '').slice(0, 30);
  } catch {
    return url.slice(0, 30);
  }
}

function messages(list: readonly ReceiptMessage[]) {
  return list.slice(0, MAX_MESSAGES).map((m) => ({
    ...(m.author === undefined ? {} : { author: excerpt(m.author, 30) }),
    text: excerpt(m.text, MESSAGE_CHARS),
  }));
}

/** What the card quotes from the story: the spoken line it should match, and its length. */
export interface QuoteFit {
  readonly line: string;
  readonly chars: number;
}

function quoteOf(receipt: Receipt, quote: QuoteFit | undefined): { excerpt?: string } {
  if (quote === undefined || receipt.passages === undefined) return {};
  const chars = Math.min(quote.chars, EXCERPT_CHARS);
  const found = pickExcerpt(receipt.passages, quote.line, chars);
  return found === undefined ? {} : { excerpt: found };
}

/**
 * `receipt-card` data for a receipt, with its text cut to `textChars` at most, and with
 * `quote`, an excerpt of the story matching the spoken line.
 */
export function receiptCardData(
  receipt: Receipt,
  textChars: number,
  quote?: QuoteFit,
): Record<string, unknown> {
  const date = receipt.publishedAt === undefined ? {} : { date: shownDay(receipt.publishedAt) };
  const author =
    receipt.author === undefined ? {} : { author: excerpt(receipt.author, AUTHOR_CHARS) };
  const base = {
    kind: receipt.kind,
    source: excerpt(receipt.source === '' ? shownLink(receipt.url) : receipt.source, SOURCE_CHARS),
    url: receipt.method === 'pasted' ? 'pasted by the user' : shownLink(receipt.url),
    ...date,
  };
  const logo = receipt.logo === undefined ? {} : { logo: receipt.logo };
  if (receipt.kind === 'chat')
    return { ...base, ...logo, messages: messages(receipt.messages ?? []) };
  const image = receipt.image === undefined ? {} : { image: receipt.image };
  const text = excerpt(receipt.text ?? '', textChars);
  return { ...base, ...author, ...logo, ...image, text, ...quoteOf(receipt, quote) };
}
