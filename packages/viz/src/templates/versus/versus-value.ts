import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { applyEntrance, entranceMs } from '../../domain/entrances.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { displayFont } from '../../domain/theme.js';
import type { TargetState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import type { ValueBox } from './versus-sides.js';
import { WAITING_TEXT } from './versus-texts.js';

export interface ValueDraw {
  readonly box: ValueBox;
  /** The side's own `value`, if any. */
  readonly value?: string;
  /** The side's action state; missing when the visual has no actions. */
  readonly state?: TargetState;
}

/** Lose tints the box only part way: the side also dims. */
const LOSE_TINT = 0.45;

function boxRects(d: ValueDraw): DisplayItem[] {
  const { x, y, width, height } = d.box;
  const shape = { kind: 'rect', x, y, width, height, radius: Math.round(height * 0.25) } as const;
  const base: DisplayItem = { ...shape, fill: 'neutral', opacity: 0.3 };
  const tone = d.state?.tone;
  if (tone === undefined || tone.progress <= 0) return [base];
  const tint = tone.token === 'win' ? tone.progress : tone.progress * LOSE_TINT;
  return [base, { ...shape, fill: tone.token, opacity: tint }];
}

function line(ctx: FrameContext, d: ValueDraw, text: string): DisplayItem[] {
  const { box } = d;
  const tone = d.state?.tone;
  const onWin = tone?.token === 'win' && tone.progress >= 0.5;
  const block = textBlock(ctx, {
    text,
    path: 'data',
    x: box.x + box.width / 2,
    y: box.y + (box.height - lineHeight(box.px)) / 2,
    maxWidth: box.width,
    preferredPx: box.px,
    font: displayFont(ctx.theme),
    align: 'center',
    color: onWin ? 'background' : 'text',
  });
  return block.items;
}

/** The new text pops in (the named `pop`, peak ≤ 1.12) over `progress`. */
function popIn(items: DisplayItem[], progress: number, box: ValueBox): DisplayItem[] {
  const total = entranceMs('pop', Number.POSITIVE_INFINITY);
  return applyEntrance({
    items,
    name: 'pop',
    localMs: progress * total,
    durationMs: Number.POSITIVE_INFINITY,
    box,
  });
}

/** What the box shows now, what it showed before, and how far the change has come. */
function texts(d: ValueDraw): { now: string; before?: string; progress: number } {
  const { state } = d;
  const own = d.value ?? WAITING_TEXT;
  if (state === undefined) return { now: own, progress: 1 };
  if (state.waiting) return { now: WAITING_TEXT, progress: 1 };
  const now = state.text ?? own;
  if (state.shown < 1) return { now, before: WAITING_TEXT, progress: state.shown };
  if (state.text === undefined) return { now, progress: 1 };
  return { now, before: state.prevText ?? own, progress: state.textIn ?? 1 };
}

/**
 * The value box: "?" while its side waits for a `reveal`, then the value pops in; a `reveal`
 * with text swaps it the same way. `win` fills the box, `lose` tints it.
 */
export function valueItems(ctx: FrameContext, d: ValueDraw): DisplayItem[] {
  const { now, before, progress } = texts(d);
  const incoming = popIn(line(ctx, d, now), progress, d.box);
  const outgoing =
    before === undefined || before === now || progress >= 1
      ? []
      : line(ctx, d, before).map((item) => fadeItem(item, 1 - progress));
  return [...boxRects(d), ...outgoing, ...incoming];
}
