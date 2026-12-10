import { bleedBox } from '../../domain/bleed.js';
import type { DisplayItem, ImageCover } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { PhotoSlots, type PhotoData, type PhotoMove } from './slots.schema.js';

/** How far a Ken Burns move zooms over the whole time on screen: slow enough to feel still. */
export const KEN_BURNS_ZOOM = 1.12;

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** The crop for this point of the move; `t` runs 0..1 at a constant speed (no easing). */
export function kenBurns(move: PhotoMove, t: number): ImageCover {
  const p = Math.min(1, Math.max(0, t));
  switch (move) {
    case 'push-in':
      return { zoom: lerp(1, KEN_BURNS_ZOOM, p), x: 0.5, y: 0.5 };
    case 'pull-out':
      return { zoom: lerp(KEN_BURNS_ZOOM, 1, p), x: 0.5, y: 0.5 };
    case 'pan-left':
      return { zoom: KEN_BURNS_ZOOM, x: lerp(1, 0, p), y: 0.5 };
    case 'pan-right':
      return { zoom: KEN_BURNS_ZOOM, x: lerp(0, 1, p), y: 0.5 };
  }
}

/** A short label on a plate in the top-left corner of the B-roll. */
export function captionItems(caption: string, ctx: FrameContext): DisplayItem[] {
  const pad = Math.round(ctx.minTextPx * 0.35);
  const block = textBlock(ctx, {
    text: caption,
    path: 'data.caption',
    ...{ x: ctx.box.x + pad, y: ctx.box.y + pad, maxWidth: ctx.box.width - 2 * pad },
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
    align: 'left',
  });
  if (block.items.length === 0) return [];
  const plate: DisplayItem = {
    kind: 'rect',
    ...{ x: ctx.box.x, y: ctx.box.y, width: block.width + 2 * pad, height: block.height + 2 * pad },
    fill: 'background',
    radius: Math.round(ctx.minTextPx * 0.3),
    opacity: 0.75,
  };
  return [plate, ...block.items];
}

function frame(data: PhotoData, ctx: FrameContext): DisplayItem[] {
  const { motion } = ctx;
  const t = motion.durationMs > 0 ? motion.localMs / motion.durationMs : 1;
  const picture: DisplayItem = {
    kind: 'image',
    ref: data.image,
    ...bleedBox(ctx.layout, ctx.size),
    cover: kenBurns(data.move ?? 'push-in', t),
  };
  return data.caption === undefined ? [picture] : [picture, ...captionItems(data.caption, ctx)];
}

export const photoTemplate = defineTemplate<PhotoData>({
  id: 'photo',
  summary:
    'Picture B-roll: a photo filling the frame (full-screen) or the top half above the speaker (split), with a slow Ken Burns move. Needs data.image, an image path from find_broll; optional caption and move (push-in, pull-out, pan-left, pan-right).',
  layouts: ['full-screen', 'split'],
  slots: PhotoSlots,
  example: { image: '/pictures/cinema.jpg', move: 'push-in' },
  frame,
});
