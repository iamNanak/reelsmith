import type { DisplayItem, DisplayRect, ImageCover } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import { circlePathData } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { MARKER } from '../receipt-card/spoken-marks.js';
import { cardBox, coverFor, decodedSize, toScreen, type Frame } from './camera.js';
import { coverAt, quoteAims } from './shot.js';
import { SourceCardSlots, type FractionBox, type SourceCardData } from './slots.schema.js';
import { lineShown, quoteSweeps, type Sweep } from './sweep.js';

/** The underline on a dark page: solid yellow, under the line. */
const UNDERLINE = '#facc15ff';
const MARKER_PAD = 0.08;
const UNDERLINE_SHARE = 0.12;

/** Room under the card for the source pill, in px; none without a source. */
function pillRoom(data: SourceCardData, ctx: FrameContext): number {
  if (data.source === undefined) return 0;
  return Math.round(lineHeight(ctx.bodyPx) + ctx.bodyPx * 1.3);
}

/**
 * The card and the screenshot size; without `imageSize` the picture takes the card's own shape.
 * plan_edit always fills `imageSize`; without it the boxes cannot be placed, so nothing is marked.
 */
function frameOf(data: SourceCardData, ctx: FrameContext): Frame {
  const area: Box = { ...ctx.box, height: ctx.box.height - pillRoom(data, ctx) };
  if (data.imageSize !== undefined)
    return { card: cardBox(area, data.imageSize), image: data.imageSize };
  const card = cardBox(area, { width: area.width, height: area.height });
  return { card, image: { width: card.width, height: card.height } };
}

/** A box on the screenshot as a screen rect, through `cover`. */
function screenRect(frame: Frame, cover: ImageCover, box: FractionBox): Box {
  const { width, height } = frame.image;
  const a = toScreen(frame, cover, { x: box.x * width, y: box.y * height });
  const b = toScreen(frame, cover, {
    x: (box.x + box.width) * width,
    y: (box.y + box.height) * height,
  });
  return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
}

/** `rect` cut to the card, or undefined when nothing of it is on the card. */
function onCard(rect: Box, card: Box): Box | undefined {
  const x = Math.max(rect.x, card.x);
  const y = Math.max(rect.y, card.y);
  const right = Math.min(rect.x + rect.width, card.x + card.width);
  const bottom = Math.min(rect.y + rect.height, card.y + card.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

/**
 * The marker's pad above and below `box`, as a share of its height: 8 %, but at most half the gap
 * to another line of the same quote above or below it, so two 40 % markers never stack.
 */
function padShare(box: FractionBox, boxes: readonly FractionBox[]): number {
  let pad = box.height * MARKER_PAD;
  for (const other of boxes) {
    if (other === box) continue;
    const gap = Math.max(other.y - (box.y + box.height), box.y - (other.y + other.height));
    if (gap >= 0) pad = Math.min(pad, gap / 2);
  }
  return pad / box.height;
}

interface Line {
  readonly rect: Box;
  readonly shown: number;
  readonly pad: number;
}

/** The marker (light page) or underline (dark page) for one line, `shown` of the way across. */
function mark({ rect, shown, pad }: Line, dark: boolean): Box {
  const width = rect.width * shown;
  if (dark)
    return { x: rect.x, y: rect.y + rect.height, width, height: rect.height * UNDERLINE_SHARE };
  const px = rect.height * pad;
  return { x: rect.x, y: rect.y - px, width, height: rect.height + 2 * px };
}

interface Marking {
  readonly frame: Frame;
  readonly cover: ImageCover;
  readonly dark: boolean;
  readonly localMs: number;
}

function quoteMarks(m: Marking, boxes: readonly FractionBox[], sweep: Sweep): DisplayRect[] {
  return boxes.flatMap((box, k): DisplayRect[] => {
    const shown = lineShown(sweep, m.localMs, k);
    if (shown <= 0) return [];
    const line = { rect: screenRect(m.frame, m.cover, box), shown, pad: padShare(box, boxes) };
    const rect = onCard(mark(line, m.dark), m.frame.card);
    if (rect === undefined) return [];
    return [{ kind: 'rect', ...rect, fill: m.dark ? UNDERLINE : MARKER }];
  });
}

/** The site under the card: a neutral pill, the one accent dot, the name at body size. */
function sourcePill(source: string, card: Box, ctx: FrameContext): DisplayItem[] {
  const pad = Math.round(ctx.bodyPx * 0.4);
  const dot = Math.round(ctx.bodyPx * 0.25);
  const textLeft = pad + 2 * dot + pad;
  const block = textBlock(ctx, {
    text: source,
    path: 'data.source',
    x: 0,
    y: 0,
    maxWidth: card.width - textLeft - pad,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
  });
  const height = block.height + 2 * pad;
  const width = textLeft + block.width + pad;
  const x = card.x + (card.width - width) / 2;
  const y = card.y + card.height + Math.round(ctx.bodyPx * 0.5);
  return [
    { kind: 'rect', x, y, width, height, fill: 'neutral', radius: height / 2 },
    { kind: 'path', d: circlePathData(x + pad + dot, y + height / 2, dot), fill: 'accent' },
    ...block.items.map((item) => ({ ...item, x: item.x + x + textLeft, y: item.y + y + pad })),
  ];
}

/**
 * Warns once per quote whose line would still be under half the text minimum at fit zoom, counting
 * the detail render loses when it decodes a very tall screenshot smaller (see `decodedSize`).
 */
function reportSmall(data: SourceCardData, frame: Frame, ctx: FrameContext): void {
  const kept = decodedSize(frame.image).height / frame.image.height;
  quoteAims(frame, data.quotes).forEach((aim, k) => {
    const cover = coverFor(frame, aim.focus, aim.zoom);
    const boxes = data.quotes[k]?.boxes ?? [];
    const small = (box: FractionBox) =>
      screenRect(frame, cover, box).height * kept < 0.5 * ctx.minTextPx;
    if (!boxes.some(small)) return;
    ctx.report({
      severity: 'warning',
      code: 'SOURCE_TEXT_SMALL',
      path: `data.quotes[${String(k)}]`,
      message: 'the quoted text is too small to read even zoomed in',
      hint: 'take the screenshot closer (browser zoom 150 %, or a narrower window) or pick a shorter quote',
    });
  });
}

function frame(data: SourceCardData, ctx: FrameContext): DisplayItem[] {
  const shot = frameOf(data, ctx);
  reportSmall(data, shot, ctx);
  const { localMs } = ctx.motion;
  const sweeps = quoteSweeps(data.quotes, ctx.motion);
  const cover = coverAt(shot, { aims: quoteAims(shot, data.quotes), sweeps }, localMs);
  const radius = ctx.bodyPx * 0.4;
  const image: DisplayItem = { kind: 'image', ref: data.image, ...shot.card, radius, cover };
  const marking = { frame: shot, cover, dark: data.page === 'dark', localMs };
  const marks =
    data.imageSize === undefined
      ? []
      : data.quotes.flatMap((quote, k) => {
          const sweep = sweeps[k];
          if (sweep === undefined || localMs < sweep.startMs) return [];
          return quoteMarks(marking, quote.boxes ?? [], sweep);
        });
  const pill = data.source === undefined ? [] : sourcePill(data.source, shot.card, ctx);
  return [image, ...marks, ...pill];
}

export const sourceCardTemplate = defineTemplate<SourceCardData>({
  id: 'source-card',
  summary:
    'A screenshot of a real web page the agent saved, zooming slowly to the quoted sentence and marking it as it is spoken. Data: image, quotes [{text, atWord?, boxes?}], source?, page? (light|dark). plan_edit adds imageSize and finds boxes on macOS; elsewhere pass boxes as 0–1 fractions of the screenshot.',
  layouts: ['full-screen', 'split'],
  slots: SourceCardSlots,
  example: {
    image: '/clips/article.png',
    imageSize: { width: 1290, height: 2796 },
    quotes: [
      {
        text: 'Rents in the city rose forty percent in two years, the fastest rise on record.',
        boxes: [
          { x: 0.06, y: 0.42, width: 0.88, height: 0.024 },
          { x: 0.06, y: 0.446, width: 0.6, height: 0.024 },
        ],
      },
    ],
    source: 'example.com',
  },
  frame,
});
