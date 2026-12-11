import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { platformOf, publicUrl, type Receipt } from '../../domain/receipt.js';
import type { PastedChat, ReceiptSource } from '../../ports/receipt-source.port.js';

const AT = '2026-01-02T03:04:05.000Z';
/** The fixed headline's lead paragraph, the only text a fake excerpt may quote. */
export const FAKE_LEAD =
  'The studio said its AI-made film earned a theatrical permit on Monday. It opens in 400 cinemas next month.';

function fakeRead(url: URL): Result<Receipt, EngineError> {
  if (url.hostname.endsWith('.down'))
    return err(engineError('RECEIPT_UNREACHABLE', `Could not read ${url.host}.`));
  if (platformOf(url) === 'discord')
    return err(engineError('RECEIPT_NOT_PUBLIC', 'Discord is private.'));
  const x = platformOf(url) === 'x';
  const shared = {
    url: url.toString(),
    publishedAt: '2026-01-01',
    fetchedAt: AT,
    recordPath: `/fake/receipts/${url.hostname}.json`,
  };
  if (x)
    return ok({
      ...shared,
      platform: 'x',
      kind: 'post',
      source: 'X',
      author: 'Studio @studio',
      text: 'Our film opens nationwide today.',
      method: 'oembed',
      fields: { text: 'oEmbed html <p>' },
    });
  return ok({
    ...shared,
    platform: 'news',
    kind: 'headline',
    source: 'Example News',
    author: 'A Reporter',
    text: 'AI film earns a theatrical permit',
    passages: [FAKE_LEAD],
    method: 'page-metadata',
    fields: { text: 'og:title', passages: '<article> or <body> <p> elements' },
  });
}

function fakePasted(chat: PastedChat): Receipt {
  const messages = chat.messages.map((m) => ({ text: m.text }));
  return {
    platform: 'discord',
    kind: 'chat',
    url: 'pasted:discord/chat',
    source: 'Discord',
    messages,
    method: 'pasted',
    fields: { messages: 'pasted by the user' },
    fetchedAt: AT,
  };
}

/**
 * Receipts without the network: a fixed post for X links, a fixed headline for any other
 * public page, RECEIPT_UNREACHABLE for hosts ending in `.down`, and Discord refused.
 */
export function createFakeReceiptSource(): ReceiptSource {
  const parse = (raw: string): Result<URL, EngineError> => {
    const url = publicUrl(raw);
    return typeof url === 'string'
      ? err(engineError('RECEIPT_BAD_URL', `That link cannot be read: ${url}.`))
      : ok(url);
  };
  return {
    platformFor: (raw) => {
      const url = parse(raw);
      return url.ok ? ok(platformOf(url.value)) : url;
    },
    fetch: (raw) => {
      const url = parse(raw);
      return Promise.resolve(url.ok ? fakeRead(url.value) : url);
    },
    pasted: (chat) => Promise.resolve(ok(fakePasted(chat))),
  };
}
