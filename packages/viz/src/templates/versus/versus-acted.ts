import { fadeItem, type DisplayItem, type DisplayRect } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { revealProgress } from '../../layout/reveal.js';
import type { BoardState, TargetState } from '../../layout/step-effects.js';
import type { TitledArea } from '../../layout/title.js';
import type { VersusData, VersusSideData } from './slots.schema.js';
import { pillItems, titleItems, type PillLayout } from './versus-board.js';
import { pictureOf, type SideParts } from './versus-sides.js';
import type { SideName } from './versus-texts.js';
import { valueItems } from './versus-value.js';

/** The board laid out once, before any action is applied. */
export interface Placed {
  readonly titled: TitledArea;
  /** The content under the title: both cards, then the pill room. */
  readonly body: Box;
  readonly boxes: readonly [Box, Box];
  readonly sides: readonly [SideParts, SideParts];
  readonly vs: readonly DisplayItem[];
  readonly pill?: PillLayout;
}

/** Card tints for a side with no value box: `win` fills part way, `lose` tints less. */
const CARD_TINT = { win: 0.45, lose: 0.3 } as const;

function cardTone(card: DisplayRect, t: TargetState): DisplayItem[] {
  const { tone } = t;
  if (tone === undefined || tone.progress <= 0) return [];
  return [{ ...card, fill: tone.token, opacity: CARD_TINT[tone.token] * tone.progress }];
}

/** A toned side drops its accent: the label turns to `text`, the box or card carries the tone. */
function labelOf(parts: SideParts, t: TargetState): readonly DisplayItem[] {
  if (t.tone === undefined || t.tone.progress <= 0) return parts.label;
  return parts.label.map((item) =>
    item.kind === 'text' && item.color === 'accent' ? { ...item, color: 'text' } : item,
  );
}

/**
 * One side under its actions: the value box waits, pops and takes the tone; without a value box
 * the card takes the tone (and the label drops its accent), and a side waiting for its `reveal` stays hidden until it lands.
 */
function actedSide(
  ctx: FrameContext,
  parts: SideParts,
  side: { readonly data: VersusSideData; readonly t: TargetState },
): DisplayItem[] {
  const { value } = side.data;
  const { t } = side;
  const box = parts.valueBox;
  const valued =
    box === undefined
      ? []
      : valueItems(ctx, { box, state: t, ...(value === undefined ? {} : { value }) });
  const tint = box === undefined ? cardTone(parts.card, t) : [];
  const shown = box === undefined ? t.shown : 1;
  const items = [
    parts.card,
    ...tint,
    ...pictureOf(parts, side.data),
    ...labelOf(parts, t),
    ...valued,
    ...parts.points,
  ];
  return items.map((item) => fadeItem(item, t.dim * shown));
}

function pillAt(ctx: FrameContext, p: Placed, state: BoardState): DisplayItem[] {
  if (state.pill === undefined || p.pill === undefined) return [];
  const top = p.body.y + p.body.height - p.pill.height;
  const centerX = p.body.x + p.body.width / 2;
  return pillItems(ctx, state.pill, { layout: p.pill, centerX, top });
}

/**
 * The board under its spoken actions (Decisions 2 and 3). A visual with a targeted `reveal`
 * shows both cards from the entrance, each value waiting on its own word; otherwise the left
 * then right build-in stays.
 */
export function actedSides(
  data: VersusData,
  ctx: FrameContext,
  board: { readonly placed: Placed; readonly state: BoardState },
): DisplayItem[] {
  const { placed: p, state } = board;
  const side = (i: 0 | 1, name: SideName) =>
    actedSide(ctx, p.sides[i], { data: data[name], t: state.target(name) });
  const first = state.anyReveal ? 1 : revealProgress(ctx, 0, 2);
  const second = state.anyReveal ? 1 : revealProgress(ctx, 1, 2);
  const later = second <= 0 ? [] : [...p.vs, ...side(1, 'right')].map((i) => fadeItem(i, second));
  const title = titleItems(ctx, {
    ...(data.title === undefined ? {} : { own: data.title }),
    ...(state.title === undefined ? {} : { title: state.title }),
    contentHeight: p.body.height,
    bodyY: p.body.y,
  });
  const left = side(0, 'left').map((i) => fadeItem(i, first));
  return [...title, ...left, ...later, ...pillAt(ctx, p, state)];
}
