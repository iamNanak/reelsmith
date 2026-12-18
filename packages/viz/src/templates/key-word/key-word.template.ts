import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { glyphItems, type Glyph } from '../../domain/glyph.js';
import { easedProgress } from '../../domain/motion.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont, onPaper } from '../../domain/theme.js';
import { highlightBoxed } from '../../layout/highlight-box.js';
import { reportTooDense } from '../../layout/reveal.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { KeyWordSlots, type KeyWordData } from './slots.schema.js';

/** The word at its largest: 11% of the frame height. */
const WORD_SHARE = 0.11;

function subBlock(ctx: FrameContext, sub: string | undefined): TextBlock | undefined {
  if (sub === undefined) return undefined;
  return textBlock(ctx, {
    text: sub,
    path: 'data.sub',
    ...{ x: ctx.box.x + ctx.box.width / 2, y: 0, maxWidth: ctx.box.width },
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
    align: 'center',
  });
}

function wordBlock(ctx: FrameContext, word: string, preferredPx: number): TextBlock {
  return textBlock(ctx, {
    text: word,
    path: 'data.word',
    ...{ x: ctx.box.x + ctx.box.width / 2, y: 0, maxWidth: ctx.box.width },
    preferredPx: Math.max(ctx.minTextPx, preferredPx),
    font: displayFont(ctx.theme),
    maxLines: 2,
    align: 'center',
    color: 'accent',
  });
}

/** The word as big as the room under the sub line allows, on at most two lines. */
function fittedWord(ctx: FrameContext, word: string, room: number): TextBlock {
  const first = wordBlock(ctx, word, Math.min(ctx.size.height * WORD_SHARE, room / 1.15));
  if (first.height <= room) return first;
  const lines = first.items.length;
  return wordBlock(ctx, word, Math.floor(room / (1.15 * lines)) - 1);
}

/** On a white stage the word is dark on one yellow box, never yellow ink on white. */
function inked(ctx: FrameContext, items: DisplayItem[]): DisplayItem[] {
  return onPaper(ctx.theme) ? highlightBoxed(items, ctx.box) : items;
}

/** The glyph to draw above the word: its square side and the gap under it. */
interface GlyphRoom {
  readonly glyph: Glyph | undefined;
  readonly side: number;
  readonly gap: number;
}

/** Glyph side per word font px, and the word's line height per font px. */
const GLYPH_PER_PX = 1.4;
const LINE_PER_PX = 1.15;

/**
 * The word fitted with room left for a glyph above it: the word gets its share of the room so
 * that a glyph 1.4x its font size still fits. Without a glyph the word gets all the room.
 */
function wordWithGlyph(ctx: FrameContext, data: KeyWordData, room: number): [TextBlock, GlyphRoom] {
  const { glyph } = data;
  if (glyph === undefined) return [fittedWord(ctx, data.word, room), { glyph, side: 0, gap: 0 }];
  const gap = Math.round(0.3 * ctx.minTextPx);
  const share = LINE_PER_PX / (LINE_PER_PX + GLYPH_PER_PX);
  const word = fittedWord(ctx, data.word, (room - gap) * share);
  const first = word.items[0];
  const wordPx = first?.kind === 'text' ? first.font.sizePx : ctx.minTextPx;
  const side = Math.round(Math.min(0.6 * ctx.box.width, GLYPH_PER_PX * wordPx));
  return [word, { glyph, side, gap }];
}

/** The glyph centred above the word, fading with it; dark ink on a white stage. */
function glyphAt(ctx: FrameContext, room: GlyphRoom, top: number): DisplayItem[] {
  if (room.glyph === undefined) return [];
  const { box } = ctx;
  const square = { x: box.x + (box.width - room.side) / 2, y: top, width: room.side };
  const color = onPaper(ctx.theme) ? 'text' : 'accent';
  return glyphItems(room.glyph, { box: { ...square, height: room.side }, color }).map((item) =>
    fadeItem(item, ctx.motion.value),
  );
}

function frame(data: KeyWordData, ctx: FrameContext): DisplayItem[] {
  const { box, motion } = ctx;
  const sub = subBlock(ctx, data.sub);
  const gap = sub === undefined ? 0 : Math.round(ctx.minTextPx * 0.3);
  const room = box.height - (sub?.height ?? 0) - gap;
  const [word, glyph] = wordWithGlyph(ctx, data, room);
  const above = glyph.side + glyph.gap;
  const height = above + word.height + gap + (sub?.height ?? 0);
  if (height > box.height) reportTooDense(ctx, 'data', 'The word and its line');
  const slack = Math.max(0, box.height - height);
  const top = box.y + (ctx.layout === 'behind-speaker' ? 0 : Math.round(slack / 2));
  const wordTop = top + above;
  const subShown = easedProgress(motion.localMs, motion.settleMs / 2, motion.settleMs);
  const words = inked(
    ctx,
    word.items.map((item) => fadeItem({ ...item, y: item.y + wordTop }, motion.value)),
  );
  const subs = (sub?.items ?? []).map((item) =>
    fadeItem({ ...item, y: item.y + wordTop + word.height + gap }, subShown),
  );
  return [...glyphAt(ctx, glyph, top), ...words, ...subs];
}

export const keyWordTemplate = defineTemplate({
  id: 'key-word',
  summary:
    'One key word or short phrase the speaker says, big in the accent colour, landing on the stressed word, with an optional small line under it. Data: word (≤ 24 chars, as spoken), sub? (≤ 48), glyph? ("icon:<name>" from find_icon or "emoji:<emoji>", drawn above the word)',
  layouts: ['lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle', 'full-screen'],
  slots: KeyWordSlots,
  example: { word: 'Retention', sub: 'the only number that matters' },
  frame,
});
