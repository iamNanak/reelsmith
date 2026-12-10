import { shownDay, type Receipt, type ReceiptMessage } from './receipt.js';

/** viz receipt-card limits. */
const SOURCE_CHARS = 30;
const AUTHOR_CHARS = 40;
const MESSAGE_CHARS = 140;
const MAX_MESSAGES = 4;

/**
 * The start of a real text, cut at a word with "…" when it is longer than `max`: an excerpt
 * of the source's own words, never a paraphrase.
 */
export function excerpt(text: string, max: number): string {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > max * 0.6 ? cut.slice(0, atWord) : cut).replace(/[\s,;:.]+$/u, '')}…`;
}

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

/** `receipt-card` data for a receipt, with its text cut to `textChars` at most. */
export function receiptCardData(receipt: Receipt, textChars: number): Record<string, unknown> {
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
  return { ...base, ...author, ...logo, ...image, text: excerpt(receipt.text ?? '', textChars) };
}
