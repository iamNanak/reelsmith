import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { reportTooDense, revealProgress } from '../../layout/reveal.js';
import { boardState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { VersusSlots, type VersusData, type VersusSideData } from './slots.schema.js';
import { actedSides, type Placed } from './versus-acted.js';
import { pillLayout, reserveTitle, type PillLayout } from './versus-board.js';
import {
  pictureGap,
  pictureOf,
  pictureSideOf,
  sideLayout,
  sideParts,
  withPicture,
  type SideLayout,
  type SideParts,
} from './versus-sides.js';
import { pillTexts, titleTexts, valueTexts, type SideName, type SlotText } from './versus-texts.js';
import { valueItems } from './versus-value.js';

/** Side by side on wide and square frames, stacked top and bottom on tall ones. */
function sideBySide(ctx: FrameContext): boolean {
  return ctx.size.width >= ctx.size.height;
}

/** The room between the two cards, where "vs" sits. */
function gapSize(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * (sideBySide(ctx) ? 1.8 : 1));
}

/** Room kept for every text an action may show, so nothing moves when one lands. */
interface Reserve {
  readonly values: Readonly<Record<SideName, readonly SlotText[]>>;
  readonly pills: readonly SlotText[];
  readonly title?: string;
}

function reserveOf(data: VersusData, ctx: FrameContext): Reserve {
  const values = { left: valueTexts(data, 'left'), right: valueTexts(data, 'right') };
  const title = reserveTitle(ctx, titleTexts(data));
  return { values, pills: pillTexts(data), ...(title === undefined ? {} : { title }) };
}

interface Measured {
  readonly sides: readonly [SideLayout, SideLayout];
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly pill?: PillLayout;
  readonly height: number;
  /** A side's picture had to shrink below the smallest worth drawing. */
  readonly small: boolean;
}

/** The smallest picture worth drawing; below this the text shrinks first. */
function minPicture(ctx: FrameContext): number {
  return ctx.minTextPx * 2;
}

interface PictureRoom {
  readonly sides: readonly [SideLayout, SideLayout];
  readonly cardWidth: number;
  /** Room left beside one card of this height once all the text and the pill are placed. */
  readonly spare: (cardHeight: number) => number;
}

/**
 * Sides with an `image` get one shared picture size and the room for it above the label. The size
 * is also capped by what is left of `room` once the text and pill are placed.
 */
function withPictures(
  ctx: FrameContext,
  data: VersusData,
  o: PictureRoom,
): readonly [SideLayout, SideLayout] {
  const [a, b] = o.sides;
  const has = [data.left.image !== undefined, data.right.image !== undefined];
  const textHeights = [a, b].filter((_, i) => has[i]).map((l) => l.height);
  if (textHeights.length === 0) return o.sides;
  const wanted = pictureSideOf(ctx, {
    ...{ cardWidth: o.cardWidth, textHeights },
    minSide: minPicture(ctx),
  });
  const room = o.spare(Math.max(a.height, b.height)) - pictureGap(ctx);
  const size = Math.max(0, Math.floor(Math.min(wanted, room)));
  return [has[0] ? withPicture(ctx, a, size) : a, has[1] ? withPicture(ctx, b, size) : b];
}

function measure(
  data: VersusData,
  ctx: FrameContext,
  { px, r, room }: { readonly px: number; readonly r: Reserve; readonly room: number },
): Measured {
  const across = sideBySide(ctx);
  const cardWidth = across ? (ctx.box.width - gapSize(ctx)) / 2 : ctx.box.width;
  const side = (name: SideName) =>
    sideLayout(ctx, { side: data[name], name, width: cardWidth, px, values: r.values[name] });
  const pill = pillLayout(ctx, r.pills, ctx.box.width);
  const pillHeight = pill === undefined ? 0 : pill.gap + pill.height;
  const total = (cardHeight: number) =>
    (across ? cardHeight : 2 * cardHeight + gapSize(ctx)) + pillHeight;
  const spare = (cardHeight: number) => (room - total(cardHeight)) / (across ? 1 : 2);
  const sides = withPictures(ctx, data, { sides: [side('left'), side('right')], cardWidth, spare });
  const cardHeight = Math.max(sides[0].height, sides[1].height);
  const small = sides.some((s) => s.pictureSide !== undefined && s.pictureSide < minPicture(ctx));
  return {
    ...{ sides, cardWidth, cardHeight, height: total(cardHeight), small },
    ...(pill === undefined ? {} : { pill }),
  };
}

/** The data without its side pictures: what a frame with no room for them draws. */
function withoutPictures(data: VersusData): VersusData {
  const bare = (side: VersusData['left']): VersusData['left'] => {
    const rest: VersusData['left'] = { ...side };
    delete rest.image;
    return rest;
  };
  return { ...data, left: bare(data.left), right: bare(data.right) };
}

/** Whether the pictures were left out because they would shrink below the smallest worth drawing. */
type Fitted = Measured & { readonly dropped: boolean };

/**
 * Points as large as the box allows, from a little over the label size down to the minimum. When
 * the pictures cannot stay worth drawing, the sides are laid out as if they had none.
 */
function fitted(data: VersusData, ctx: FrameContext, r: Reserve): Fitted {
  const room = withTitle(ctx, r.title).body.height;
  const fit = (d: VersusData) =>
    largestFit({
      fromPx: ctx.bodyPx * 1.3,
      minPx: ctx.minTextPx,
      build: (px) => measure(d, ctx, { px, r, room }),
      fits: (m) => m.height <= room && !m.small,
    });
  const withPics = fit(data);
  if (!withPics.small) return { ...withPics, dropped: false };
  return { ...fit(withoutPictures(data)), dropped: true };
}

function cards(m: Measured, body: Box, ctx: FrameContext): [Box, Box] {
  const size = { width: m.cardWidth, height: m.cardHeight };
  const shift = m.cardWidth + gapSize(ctx);
  if (sideBySide(ctx)) {
    return [
      { x: body.x, y: body.y, ...size },
      { x: body.x + shift, y: body.y, ...size },
    ];
  }
  return [
    { x: body.x, y: body.y, ...size },
    { x: body.x, y: body.y + m.cardHeight + gapSize(ctx), ...size },
  ];
}

function vsItems(ctx: FrameContext, [a, b]: [Box, Box]): DisplayItem[] {
  const across = sideBySide(ctx);
  const cx = across ? (a.x + a.width + b.x) / 2 : a.x + a.width / 2;
  const cy = across ? a.y + a.height / 2 : (a.y + a.height + b.y) / 2;
  const vs = textBlock(ctx, {
    text: 'vs',
    path: 'data',
    ...{ x: cx, y: 0, maxWidth: gapSize(ctx) * 2 },
    preferredPx: ctx.minTextPx,
    font: bodyFont(ctx.theme),
    align: 'center',
    color: 'neutral',
  });
  return vs.items.map((item) => ({ ...item, y: cy - item.font.sizePx / 2 }));
}

/** A side as data alone draws it: the card, its name, its value (if any) and its points. */
function plainSide(ctx: FrameContext, parts: SideParts, side: VersusSideData): DisplayItem[] {
  const { value } = side;
  const box = parts.valueBox;
  const valued =
    box === undefined ? [] : valueItems(ctx, { box, ...(value === undefined ? {} : { value }) });
  return [parts.card, ...pictureOf(parts, side), ...parts.label, ...valued, ...parts.points];
}

function reportPicturesDropped(ctx: FrameContext): void {
  ctx.report({
    severity: 'warning',
    code: 'PICTURES_DROPPED',
    path: 'data',
    message: 'No room for the side pictures at this text length; they are left out.',
    hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
  });
}

function placed(data: VersusData, ctx: FrameContext): Placed {
  const reserve = reserveOf(data, ctx);
  const m = fitted(data, ctx, reserve);
  const titled = withTitle(ctx, reserve.title, m.height);
  if (m.height > titled.body.height) reportTooDense(ctx, 'data', 'The two sides');
  if (m.dropped) reportPicturesDropped(ctx);
  const boxes = cards(m, titled.body, ctx);
  const accent: SideName = data.highlight ?? 'right';
  const part = (i: 0 | 1, name: SideName) =>
    sideParts(ctx, { layout: m.sides[i], card: boxes[i], accent: accent === name });
  const sides = [part(0, 'left'), part(1, 'right')] as const;
  const body = { ...titled.body, height: m.height };
  return { titled, body, boxes, sides, vs: vsItems(ctx, boxes), ...pillOf(m) };
}

function pillOf(m: Measured): Pick<Placed, 'pill'> {
  return m.pill === undefined ? {} : { pill: m.pill };
}

function frame(data: VersusData, ctx: FrameContext): DisplayItem[] {
  const p = placed(data, ctx);
  const state = data.actions === undefined ? undefined : boardState(data.actions, ctx);
  if (state?.has === true) return actedSides(data, ctx, { placed: p, state });
  const left = plainSide(ctx, p.sides[0], data.left);
  const right = plainSide(ctx, p.sides[1], data.right);
  const first = revealProgress(ctx, 0, 2);
  const second = revealProgress(ctx, 1, 2);
  const later = second <= 0 ? [] : [...p.vs, ...right].map((i) => fadeItem(i, second));
  return [...p.titled.items, ...left.map((i) => fadeItem(i, first)), ...later];
}

export const versusTemplate = defineTemplate({
  id: 'versus',
  summary:
    'Two named sides compared, each with an optional value box (e.g. "₹18 L") and up to 3 short points, "vs" between; the left shows first, then the right; the highlighted side (default right) is in the accent colour. Stacked on tall frames, side by side on wide ones. With actions (targets "left", "right") it builds up on spoken words: reveal a value from "?", focus a side, win/lose, a pill under the cards, a new title (reveal with text swaps a value). Data: title?, left{label, value?, points?[≤3], image? (file path, icon:name or emoji:x, above the name)}, right{label, value?, points?[≤3], image?}, highlight? ("left" | "right"), actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): "left"|"right", text?}]',
  layouts: ['full-screen', 'split', 'face-circle'],
  slots: VersusSlots,
  example: {
    left: { label: 'Agency', points: ['$2,000 a month', 'Two weeks'] },
    right: { label: 'Reelsmith', points: ['Free', 'Two minutes'] },
  },
  actionTargets: () => ['left', 'right'],
  frame,
});
