import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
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

function frame(data: KeyWordData, ctx: FrameContext): DisplayItem[] {
  const { box, motion } = ctx;
  const sub = subBlock(ctx, data.sub);
  const gap = sub === undefined ? 0 : Math.round(ctx.minTextPx * 0.3);
  const word = fittedWord(ctx, data.word, box.height - (sub?.height ?? 0) - gap);
  const height = word.height + gap + (sub?.height ?? 0);
  if (height > box.height) reportTooDense(ctx, 'data', 'The word and its line');
  const slack = Math.max(0, box.height - height);
  const top = box.y + (ctx.layout === 'behind-speaker' ? 0 : Math.round(slack / 2));
  const subShown = easedProgress(motion.localMs, motion.settleMs / 2, motion.settleMs);
  const words = inked(
    ctx,
    word.items.map((item) => fadeItem({ ...item, y: item.y + top }, motion.value)),
  );
  const subs = (sub?.items ?? []).map((item) =>
    fadeItem({ ...item, y: item.y + top + word.height + gap }, subShown),
  );
  return [...words, ...subs];
}

export const keyWordTemplate = defineTemplate({
  id: 'key-word',
  summary:
    'One key word or short phrase the speaker says, big in the accent colour, landing on the stressed word, with an optional small line under it. Data: word (≤ 24 chars, as spoken), sub? (≤ 48)',
  layouts: ['lower-plate', 'behind-speaker', 'split', 'full-screen'],
  slots: KeyWordSlots,
  example: { word: 'Retention', sub: 'the only number that matters' },
  frame,
});
