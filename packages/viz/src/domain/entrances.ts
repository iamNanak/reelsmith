import { easeBounceOut } from 'd3-ease';
import { fadeItem } from './display-list.js';
import type { DisplayItem, DisplayPath, DisplayText, ItemTransform } from './display-list.js';
import { ease } from './easing.js';
import type { Box } from './safe-area.js';

/** The named ways a visual can arrive. */
export type EntranceName =
  'fade' | 'rise' | 'pop' | 'bounce' | 'slide-up' | 'slide-left' | 'draw-on' | 'count-up' | 'type';

export const ENTRANCE_NAMES: readonly EntranceName[] = [
  'fade',
  'rise',
  'pop',
  'bounce',
  'slide-up',
  'slide-left',
  'draw-on',
  'count-up',
  'type',
];

export interface EntranceInput {
  readonly items: readonly DisplayItem[];
  readonly name: EntranceName;
  /** Time since the visual appeared, in ms. */
  readonly localMs: number;
  /** How long the visual stays on screen, in ms. */
  readonly durationMs: number;
  readonly box: Box;
}

const MIN_MS = 120;
const MAX_SHARE = 0.4;
const BASE_MS: Record<EntranceName, number> = {
  fade: 300,
  rise: 400,
  pop: 400,
  bounce: 500,
  'slide-up': 400,
  'slide-left': 400,
  'draw-on': 400,
  'count-up': 400,
  type: 500,
};

/** How long the entrance runs: its own length, at most 40% of the visual, at least 120 ms. */
export function entranceMs(name: EntranceName, durationMs: number): number {
  return Math.max(MIN_MS, Math.min(BASE_MS[name], durationMs * MAX_SHARE));
}

const cubicOut = (p: number): number => ease({ kind: 'cubic-out' }, p);
const BACK = { kind: 'back-out', overshoot: 1.7 } as const;
const MAX_PEAK = 1.11;

function rawBackPeak(): number {
  let peak = 1;
  for (let i = 0; i <= 200; i += 1) peak = Math.max(peak, ease(BACK, i / 200));
  return peak;
}
const BACK_PEAK = rawBackPeak();
const BACK_GAIN = BACK_PEAK > MAX_PEAK ? (MAX_PEAK - 1) / (BACK_PEAK - 1) : 1;

/** Back-out squeezed so the overshoot never passes MAX_PEAK; still 0 at p = 0 and 1 at p = 1. */
function popScale(p: number): number {
  return 1 + (ease(BACK, p) - 1) * BACK_GAIN;
}

const IDENTITY: ItemTransform = { scale: 1, originX: 0, originY: 0 };

interface Motion {
  readonly scale?: number;
  readonly originX?: number;
  readonly originY?: number;
  readonly dx?: number;
  readonly dy?: number;
}

/**
 * Adds a scale (about `originX/originY`) and a move on top of whatever transform the item has:
 * scales multiply, moves add. The entrance's origin is used only when it actually scales.
 */
function withMotion(item: DisplayItem, motion: Motion): DisplayItem {
  const old = item.transform ?? IDENTITY;
  const scale = motion.scale ?? 1;
  const own = item.transform === undefined || scale !== 1;
  const origin = own ? { ...old, ...defined(motion) } : old;
  const transform: ItemTransform = {
    scale: old.scale * scale,
    originX: origin.originX,
    originY: origin.originY,
    dx: (old.dx ?? 0) + (motion.dx ?? 0),
    dy: (old.dy ?? 0) + (motion.dy ?? 0),
  };
  return { ...item, transform };
}

/** The origin fields of a motion, if it sets them. */
function defined(motion: Motion): Partial<Pick<ItemTransform, 'originX' | 'originY'>> {
  if (motion.originX === undefined || motion.originY === undefined) return {};
  return { originX: motion.originX, originY: motion.originY };
}

type Step = (item: DisplayItem, p: number, box: Box) => DisplayItem;

const fade: Step = (item, p) => fadeItem(item, cubicOut(p));

const rise: Step = (item, p, box) =>
  fadeItem(withMotion(item, { dy: (1 - cubicOut(p)) * 0.06 * box.height }), cubicOut(p));

const pop: Step = (item, p, box) =>
  withMotion(item, {
    scale: popScale(p),
    originX: box.x + box.width / 2,
    originY: box.y + box.height / 2,
  });

const bounce: Step = (item, p, box) =>
  withMotion(item, { dy: -(1 - easeBounceOut(p)) * 0.3 * box.height });

const slideUp: Step = (item, p, box) =>
  fadeItem(withMotion(item, { dy: (1 - cubicOut(p)) * 0.25 * box.height }), cubicOut(p));

const slideLeft: Step = (item, p, box) =>
  fadeItem(withMotion(item, { dx: (1 - cubicOut(p)) * 0.25 * box.width }), cubicOut(p));

function drawPath(item: DisplayPath, p: number): DisplayPath {
  const start = item.trim?.start ?? 0;
  const end = item.trim === undefined ? p : start + (item.trim.end - start) * p;
  return { ...item, trim: { start, end } };
}

const drawOn: Step = (item, p) =>
  item.kind === 'path' ? drawPath(item, p) : fade(item, p, NO_BOX);

/** Characters to show: `ceil(p × length)`, never ending between the halves of a surrogate pair. */
function visibleChars(text: string, p: number): number {
  const count = Math.ceil(p * text.length);
  if (count <= 0 || count >= text.length) return Math.min(count, text.length);
  const last = text.charCodeAt(count - 1);
  return last >= 0xd800 && last <= 0xdbff ? count + 1 : count;
}

function typeText(item: DisplayText, p: number): DisplayText {
  return { ...item, text: item.text.slice(0, visibleChars(item.text, p)) };
}

const typeOn: Step = (item, p) =>
  item.kind === 'text' ? typeText(item, p) : fade(item, p, NO_BOX);

const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

const STEPS: Record<EntranceName, Step> = {
  fade,
  rise,
  pop,
  bounce,
  'slide-up': slideUp,
  'slide-left': slideLeft,
  'draw-on': drawOn,
  'count-up': fade,
  type: typeOn,
};

/**
 * The items as they look `localMs` into the entrance. Pure: the input is never changed. After
 * the entrance (progress 1) the same items come back untouched.
 */
export function applyEntrance(input: EntranceInput): DisplayItem[] {
  const total = entranceMs(input.name, input.durationMs);
  const p = Math.min(1, Math.max(0, input.localMs / total));
  if (p >= 1) return [...input.items];
  const step = STEPS[input.name];
  return input.items.map((item) => step(item, p, input.box));
}
