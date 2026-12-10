import type { EngineError, Result } from '@reelsmith/schema';
import type { Receipt, ReceiptMessage, ReceiptPlatform } from '../domain/receipt.js';

/** A chat the user pasted or exported (Discord has no public pages; it is never fetched). */
export interface PastedChat {
  readonly platform: 'discord';
  readonly messages: readonly ReceiptMessage[];
  /** The channel or server name the user gave, shown as the card's source. */
  readonly where?: string;
  /** Show other people's names; off by default, so only the user's own words carry a name. */
  readonly showNames?: boolean;
}

interface FetchOptions {
  readonly signal?: AbortSignal | undefined;
}

/**
 * Public receipts, one adapter per platform behind one desk: X and YouTube oEmbed, Reddit's
 * public JSON, Instagram oEmbed (needs a Meta app token, off without one), and page metadata
 * for news, blogs, Threads and LinkedIn. Public only: no logins, no cookies; robots.txt is
 * respected for pages; every receipt gets a provenance record (URL, platform, time, method,
 * fields used). Error codes: RECEIPT_BAD_URL, RECEIPT_NOT_PUBLIC (Discord and other private
 * places), RECEIPT_NEEDS_TOKEN, RECEIPT_ROBOTS, RECEIPT_UNREACHABLE, RECEIPT_NO_TEXT, ABORTED.
 */
export interface ReceiptSource {
  /** The platform a URL would be read as, or why it cannot be. */
  platformFor(url: string): Result<ReceiptPlatform, EngineError>;
  fetch(url: string, options: FetchOptions): Promise<Result<Receipt, EngineError>>;
  /** A pasted chat as a receipt, with its record saved. */
  pasted(chat: PastedChat): Promise<Result<Receipt, EngineError>>;
}

/** One platform's reader inside the desk. */
export interface PlatformReader {
  readonly platform: ReceiptPlatform;
  handles(url: URL): boolean;
  read(
    url: URL,
    options: FetchOptions,
  ): Promise<Result<Omit<Receipt, 'fetchedAt' | 'recordPath'>, EngineError>>;
}
