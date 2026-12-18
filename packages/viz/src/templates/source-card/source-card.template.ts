import type { DisplayItem, DisplayRect, ImageCover } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import { circlePathData } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { MARKER } from '../receipt-card/spoken-marks.js';
import { cardBox, coverFor, toScreen, type Frame } from './camera.js';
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

/** The card and the screenshot size; without `imageSize` the picture takes the card's own shape. */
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

/** The marker (light page) or underline (dark page) for one line, `shown` of the way across. */
function mark(line: Box, shown: number, dark: boolean): Box {
  const width = line.width * shown;
  if (dark)
    return { x: line.x, y: line.y + line.height, width, height: line.height * UNDERLINE_SHARE };
  const pad = line.height * MARKER_PAD;
  return { x: line.x, y: line.y - pad, width, height: line.height + 2 * pad };
}

interface Marking {
  readonly frame: Frame;
  readonly cover: ImageCover;
  readonly dark: boolean;
  readonly localMs: number;
}

function quoteMarks(m: Marking, boxes: readonly FractionBox[], sweep: Sweep): DisplayRect[] {
  return boxes.flatMap((box, line): DisplayRect[] => {
    const shown = lineShown(sweep, m.localMs, line);
    if (shown <= 0) return [];
    const rect = onCard(mark(screenRect(m.frame, m.cover, box), shown, m.dark), m.frame.card);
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

/** Warns once per quote whose line would still be under half the text minimum at fit zoom. */
function reportSmall(data: SourceCardData, frame: Frame, ctx: FrameContext): void {
  quoteAims(frame, data.quotes).forEach((aim, k) => {
    const cover = coverFor(frame, aim.focus, aim.zoom);
    const boxes = data.quotes[k]?.boxes ?? [];
    if (!boxes.some((box) => screenRect(frame, cover, box).height < 0.5 * ctx.minTextPx)) return;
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
  const marks = data.quotes.flatMap((quote, k) => {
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
