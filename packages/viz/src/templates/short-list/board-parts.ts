import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { applyEntrance, entranceMs } from '../../domain/entrances.js';
import type { Box } from '../../domain/safe-area.js';
import { stepStartMs } from '../../domain/steps.js';
import type { VisualAction } from '../../domain/steps-slot.js';
import type { FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import type { BoardState, TargetState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle, type TitledArea } from '../../layout/title.js';

/*
 * Pieces the list templates share when `data.actions` drive the board: the title a `title`
 * action swaps, the pill under the board, and which reveal fired last. Kept beside short-list
 * (steps-list imports it); a candidate for `layout/` once every board template uses it.
 */

/** What the board helpers read: the frame, the visual's actions and their folded state. */
export interface ActionBoard {
  readonly ctx: FrameContext;
  readonly actions: readonly VisualAction[];
  readonly state: BoardState;
}

/** The `win` / `lose` token once its action has started; undefined otherwise. */
export function toneOf(target: TargetState): 'win' | 'lose' | undefined {
  return target.tone !== undefined && target.tone.progress > 0 ? target.tone.token : undefined;
}

/** The actions whose word has been reached, in listed order. */
function reached(actions: readonly VisualAction[], ctx: FrameContext): VisualAction[] {
  return actions.filter((action) => {
    const startMs = stepStartMs(action, ctx.motion.spoken);
    return startMs !== undefined && ctx.motion.localMs >= startMs;
  });
}

/** The longest text by width: what a slot must keep room for so nothing jumps when it lands. */
export function widestText(texts: readonly string[]): string {
  const size = (text: string): number => estimateTextWidth(text, 100);
  return texts.reduce(
    (widest, text) => (size(text) > size(widest) ? text : widest),
    texts[0] ?? '',
  );
}

/** Every text a 1-based target can show: the data's own, then each `reveal` text for it. */
export function targetTexts(actions: readonly VisualAction[], id: string, own: string): string[] {
  const reveals = actions.filter((a) => a.do === 'reveal' && a.target === id);
  return [own, ...reveals.flatMap((a) => (a.text === undefined ? [] : [a.text]))];
}

/** The ids that have their own `reveal`: they wait for it. */
export function revealTargets(actions: readonly VisualAction[]): ReadonlySet<string> {
  return new Set(actions.flatMap((a) => (a.do === 'reveal' && a.target ? [a.target] : [])));
}

/** The 0-based item whose reveal started last (ties: listed later); undefined before any. */
export function latestRevealed(
  actions: readonly VisualAction[],
  ctx: FrameContext,
  count: number,
): number | undefined {
  let latest: { index: number; startMs: number } | undefined;
  for (const action of reached(actions, ctx)) {
    const index = Number(action.target) - 1;
    const startMs = stepStartMs(action, ctx.motion.spoken) ?? 0;
    const isItem = action.do === 'reveal' && Number.isInteger(index) && index >= 0;
    if (isItem && index < count && (latest === undefined || startMs >= latest.startMs)) {
      latest = { index, startMs };
    }
  }
  return latest?.index;
}

/**
 * The text shown before the latest `reveal` with text for `id`, to fade out under the new one;
 * undefined when that reveal is also the one that first showed the item (nothing was on screen).
 */
function replacedText({ actions, ctx }: ActionBoard, id: string, own: string): string | undefined {
  const reveals = reached(actions, ctx).filter((a) => a.do === 'reveal' && a.target === id);
  const last = reveals.findLastIndex((a) => a.text !== undefined);
  if (last <= 0) return undefined;
  const before = reveals.slice(0, last).findLast((a) => a.text !== undefined);
  return before?.text ?? own;
}

/** New text pops in over `progress` (the named `pop`, peak ≤ 1.12) about its own box. */
function popIn(items: readonly DisplayItem[], progress: number, box: Box): DisplayItem[] {
  const long = 60_000;
  const localMs = progress * entranceMs('pop', long);
  return applyEntrance({ items, name: 'pop', localMs, durationMs: long, box });
}

export interface Swap {
  readonly id: string;
  /** The data's own text for the target. */
  readonly own: string;
  readonly target: TargetState;
  /** The shown text's items, and the box they pop about. */
  readonly items: readonly DisplayItem[];
  readonly box: Box;
  /** Draws a replaced text at the same place. */
  readonly draw: (text: string) => readonly DisplayItem[];
}

/** The shown text; while a later `reveal` text eases in, the old one fades out under it. */
export function swappedText(board: ActionBoard, swap: Swap): DisplayItem[] {
  const textIn = swap.target.textIn ?? 1;
  const old = textIn < 1 ? replacedText(board, swap.id, swap.own) : undefined;
  if (old === undefined) return [...swap.items];
  const fading = swap.draw(old).map((item) => fadeItem(item, 1 - textIn));
  return [...fading, ...popIn(swap.items, textIn, swap.box)];
}

const pillPad = (ctx: FrameContext): number => Math.round(ctx.minTextPx * 0.4);
const pillHeight = (ctx: FrameContext): number => lineHeight(ctx.bodyPx) + 2 * pillPad(ctx);

/** `pill` actions that carry text, with their index for issue paths. */
function pillTexts(actions: readonly VisualAction[]): { text: string; index: number }[] {
  return actions.flatMap((a, index) =>
    a.do === 'pill' && a.text !== undefined ? [{ text: a.text, index }] : [],
  );
}

/** Height kept under the content for the pill (gap + pill); 0 when no action shows one. */
export function pillRoom(ctx: FrameContext, actions: readonly VisualAction[]): number {
  return pillTexts(actions).length > 0 ? pillHeight(ctx) + Math.round(ctx.minTextPx * 0.5) : 0;
}

/** The pill drawn in the `pillRoom` that starts at `top`: one width for every pill text. */
export function pillItems({ ctx, actions, state }: ActionBoard, top: number): DisplayItem[] {
  const pad = pillPad(ctx);
  const y = top + Math.round(ctx.minTextPx * 0.5);
  const centre = ctx.box.x + ctx.box.width / 2;
  const blocks = pillTexts(actions).map(({ text, index }) => ({
    text,
    block: textBlock(ctx, {
      text,
      path: `data.actions[${String(index)}].text`,
      ...{ x: centre, y: y + pad, maxWidth: ctx.box.width - 2 * pad },
      preferredPx: ctx.bodyPx,
      font: bodyFont(ctx.theme),
      align: 'center',
      color: 'background',
    }),
  }));
  const shown = blocks.findLast((b) => b.text === state.pill?.text);
  if (state.pill === undefined || shown === undefined) return [];
  const width = Math.max(...blocks.map((b) => b.block.width)) + 2 * pad;
  const height = pillHeight(ctx);
  const rect: DisplayItem = {
    kind: 'rect',
    ...{ x: centre - width / 2, y, width, height },
    fill: 'win',
    radius: Math.round(height / 2),
  };
  return [rect, ...shown.block.items].map((item) => fadeItem(item, state.pill?.progress ?? 0));
}

const firstY = (items: readonly DisplayItem[]): number | undefined => {
  const first = items[0];
  return first === undefined || first.kind === 'path' ? undefined : first.y;
};

interface TitleInput {
  readonly title: string | undefined;
  readonly actions: readonly VisualAction[];
  readonly state: BoardState;
  readonly contentHeight?: number;
}

/** The title texts in the order they take over: the data's own, then each `title` action's. */
function titleTexts({ title, actions }: TitleInput): string[] {
  const own = title === undefined ? [] : [title];
  return [...own, ...actions.flatMap((a) => (a.do === 'title' && a.text ? [a.text] : []))];
}

/**
 * `withTitle` with room kept for the tallest title any action can show; the shown title
 * cross-fades into a `title` action's text and sits top-aligned in that room.
 */
export function boardTitle(ctx: FrameContext, input: TitleInput): TitledArea {
  const areas = titleTexts(input).map((text) => withTitle(ctx, text, input.contentHeight));
  const room = areas.reduce<TitledArea | undefined>(
    (tallest, area) => (tallest === undefined || area.body.y > tallest.body.y ? area : tallest),
    undefined,
  );
  if (room === undefined) return withTitle(ctx, undefined, input.contentHeight);
  const top = firstY(room.items) ?? room.body.y;
  const drawn = (text: string | undefined, opacity: number): DisplayItem[] => {
    if (text === undefined || opacity <= 0) return [];
    const own = withTitle(ctx, text, input.contentHeight).items;
    const dy = top - (firstY(own) ?? top);
    return own.map((item) =>
      fadeItem(item.kind === 'path' ? item : { ...item, y: item.y + dy }, opacity),
    );
  };
  const next = input.state.title;
  const items =
    next === undefined
      ? drawn(input.title, 1)
      : [
          ...drawn(next.prevText ?? input.title, 1 - next.progress),
          ...drawn(next.text, next.progress),
        ];
  return { items, body: room.body };
}
