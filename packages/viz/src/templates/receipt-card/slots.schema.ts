import { z } from 'zod';
import { imagePathSlot, slotText } from '../../domain/slots.js';

const RECEIPT_KINDS = ['post', 'headline', 'chat'] as const;
/** About four lines of the card at the 4% text floor on 9:16. */
export const EXCERPT_CHARS = 200;

const ChatMessage = z.strictObject({
  /** The sender's name or @handle. Leave it out to keep them anonymous (the default for chats). */
  author: slotText(30).optional(),
  /** The message exactly as written. */
  text: slotText(140),
});

const ReceiptFields = z.strictObject({
  /** post: a public post; headline: a news headline; chat: a few chat messages. */
  kind: z.enum(RECEIPT_KINDS, { error: 'kind must be "post", "headline" or "chat"' }),
  /** Where it was published: the platform or site name, e.g. "X", "Reuters", "Discord". */
  source: slotText(30),
  /** The poster's name or @handle, or a headline's byline. */
  author: slotText(40).optional(),
  /** The post or headline exactly as published (post and headline only). */
  text: slotText(200).optional(),
  /** 1–4 messages in order (chat only). */
  messages: z
    .array(ChatMessage)
    .min(1, { error: 'a chat needs at least 1 message' })
    .max(4, { error: 'at most 4 messages stay readable' })
    .optional(),
  /**
   * A passage copied word for word from the article or post (its lead paragraph, or the
   * sentence the speaker reads), shown in quotes under the headline. Words the speaker reads
   * aloud get a highlight that follows the speech. Post and headline only.
   */
  excerpt: slotText(EXCERPT_CHARS).optional(),
  /** When it was published, as written on the page, e.g. "12 Mar 2026". */
  date: slotText(24).optional(),
  /** Where the agent found it, shortened, e.g. "x.com/naval/status/1234". */
  url: slotText(80),
  /** The article's or post's lead picture (og:image): an image path on this computer. */
  image: imagePathSlot('image must be a .jpg, .jpeg, .png or .webp file path').optional(),
  /** The site's icon, drawn left of the source name: an image path on this computer. */
  logo: imagePathSlot('logo must be a .jpg, .jpeg, .png or .webp file path').optional(),
});

type Fields = z.output<typeof ReceiptFields>;
type Issue = readonly [path: keyof Fields, message: string];

function publishedIssues(data: Fields): Issue[] {
  const issues: Issue[] = [];
  if (data.text === undefined) {
    issues.push(['text', `a ${data.kind} needs text: the words exactly as published`]);
  }
  if (data.messages !== undefined) {
    issues.push(['messages', 'messages are only for kind "chat"; put the words in text']);
  }
  return issues;
}

function chatIssues(data: Fields): Issue[] {
  const issues: Issue[] = [];
  if (data.messages === undefined) {
    issues.push(['messages', 'a chat needs messages: 1–4 items of {author?, text}']);
  }
  if (data.text !== undefined)
    issues.push(['text', 'a chat has no text; put each line in messages']);
  if (data.author !== undefined) {
    issues.push(['author', "a chat has no author; put each sender's name on their message"]);
  }
  if (data.image !== undefined) issues.push(['image', 'a chat has no lead picture; drop image']);
  if (data.excerpt !== undefined) issues.push(['excerpt', 'a chat has no excerpt; drop excerpt']);
  return issues;
}

/** A receipt of a real public post, headline or chat the agent fetched, with where it came from. */
export const ReceiptCardSlots = ReceiptFields.superRefine((data, ctx) => {
  const issues = data.kind === 'chat' ? chatIssues(data) : publishedIssues(data);
  for (const [path, message] of issues) ctx.addIssue({ code: 'custom', path: [path], message });
});

export type ReceiptCardData = z.output<typeof ReceiptCardSlots>;
export type ChatMessageData = z.output<typeof ChatMessage>;
