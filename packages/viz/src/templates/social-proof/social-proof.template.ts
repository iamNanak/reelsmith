import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { commentPieces } from './comment-pieces.js';
import { counterPieces } from './counter-pieces.js';
import { heartPieces } from './heart-pieces.js';
import { SocialProofSlots, type SocialProofData } from './slots.schema.js';

function frame(data: SocialProofData, ctx: FrameContext): DisplayItem[] {
  if (data.kind === 'comment') return commentPieces(data, ctx);
  if (data.kind === 'followers') return counterPieces(data, ctx);
  return [...counterPieces(data, ctx), ...heartPieces(ctx, ctx.box)];
}

export const socialProofTemplate = defineTemplate({
  id: 'social-proof',
  summary:
    'Social proof: a viewer comment card, a follower count ticking to a milestone, or a like count with floating hearts. Data: kind comment {handle, text, avatar?} | followers {from, to, label?, milestone?} | likes {count, label?}',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: SocialProofSlots,
  example: {
    kind: 'comment',
    handle: '@maya.codes',
    text: 'This cut my editing time in half. Where has this been all my life?',
  },
  frame,
});
