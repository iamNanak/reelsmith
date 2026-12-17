import { z } from 'zod';
import { imagePathSlot, slotText } from '../../domain/slots.js';

const CommentSlots = z.strictObject({
  kind: z.literal('comment'),
  /** Who wrote it, e.g. "@maya.codes". */
  handle: slotText(30),
  /** The comment, quoted. Kept short so the card stays readable. */
  text: slotText(500).refine((text) => text.length <= 120, {
    error: 'a comment holds at most 120 characters; quote the part that matters',
  }),
  /** A picture of the commenter; a coloured circle is drawn when missing. */
  avatar: imagePathSlot('avatar must be a .jpg, .jpeg, .png or .webp file path').optional(),
});

const FollowersSlots = z.strictObject({
  kind: z.literal('followers'),
  /** The count the number starts at. */
  from: z.int().min(0),
  /** The count it lands on, when the stressed word is spoken. */
  to: z.int().min(0),
  label: slotText(16).default('followers'),
  /** Shown instead of the number once it lands, e.g. "100K club". Only when counting up. */
  milestone: slotText(24).optional(),
});

const LikesSlots = z.strictObject({
  kind: z.literal('likes'),
  count: z.int().min(0),
  label: slotText(16).default('likes'),
});

export const SocialProofSlots = z.discriminatedUnion('kind', [
  CommentSlots,
  FollowersSlots,
  LikesSlots,
]);

export type SocialProofData = z.output<typeof SocialProofSlots>;
export type CommentData = z.output<typeof CommentSlots>;
export type FollowersData = z.output<typeof FollowersSlots>;
export type LikesData = z.output<typeof LikesSlots>;
