import type { PlanIssue } from '@reelsmith/schema';
import type { EmojiFrameFn, EmojiImages } from '../ports/emoji-frames.port.js';
import type { PassEmojis } from './frame-passes.js';
import type { ScheduledEmoji } from './emoji-setup.js';

/** The asset holding the emoji images, for the install hint. */
const PACK_ID = 'emoji:noto';

function packMissing(codes: readonly string[]): PlanIssue {
  return {
    severity: 'warning',
    code: 'EMOJI_PACK_MISSING',
    path: 'emojis',
    message: `Emoji images were not found, so these pops were skipped: ${codes.join(', ')}.`,
    hint: `Install the emoji pack with install_assets { "ids": ["${PACK_ID}"] }, then render again.`,
  };
}

/**
 * Decodes the images the scheduled pops need and keeps only the pops it has images for; the
 * rest are reported once. Undefined when no pop is left to draw.
 */
export async function emojiPassInput(
  deps: { readonly emojiFrames?: EmojiFrameFn; readonly emojiImages?: EmojiImages },
  scheduled: readonly ScheduledEmoji[],
  placement?: 'caption',
): Promise<{ emojis?: PassEmojis; issues: PlanIssue[] }> {
  const frames = deps.emojiFrames;
  if (scheduled.length === 0 || frames === undefined) return { issues: [] };
  const codes = [...new Set(scheduled.map((item) => item.pop.emoji))].sort();
  if (deps.emojiImages === undefined) return { issues: [packMissing(codes)] };
  const loaded = await deps.emojiImages.load(codes);
  const missing = new Set(loaded.missing);
  const drawable = scheduled.filter((item) => !missing.has(item.pop.emoji));
  const issues = missing.size === 0 ? [] : [packMissing([...missing].sort())];
  if (drawable.length === 0) return { issues };
  const emojis = { frames, images: loaded.images, scheduled: drawable };
  return { emojis: placement === undefined ? emojis : { ...emojis, placement }, issues };
}
