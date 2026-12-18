import { ease } from '@reelsmith/viz';
import type {
  DisplayColor,
  DisplayImage,
  DisplayItem,
  DisplayList,
  ThemeFont,
} from '../ports/visual-frames.port.js';
import { countAt, countWidth, formatCount, type HookCount } from './hook-count.js';
import type { HookCue, HookImage } from './hook-cue.js';
import { fitNumberFont, type HeaderNumberBox, type HookHeaderLayout } from './hook-header.js';

/**
 * One frame of the hook header (motion item #13): the picture pops in over 0–350 ms with the
 * named `pop` (peak ≤ 1.12, the only overshoot allowed here), the number's plate fades in over
 * the first 150 ms and the number counts from 150 to 1300 ms (slowing into `to`, never past it),
 * then every part fades out over the hook's own exit window. Times are ms since the hook first
 * shows. Pure: text width comes from the caller's `measure` (the real font, via the painter).
 */
export const HEADER_POP_MS = 350;
export const HEADER_COUNT_FROM_MS = 150;
export const HEADER_COUNT_TO_MS = 1300;
export const HEADER_NUMBER_FADE_MS = 150;
/** The exit fade used when the hook's template has no exit phase. */
export const HEADER_FADE_MS = 200;

/** The local window (ms since the hook shows) over which the header fades out. */
export interface HeaderExit {
  readonly fromMs: number;
  readonly toMs: number;
}

/** The fitted header in frame pixels plus its exit window: what the hook placer hands over. */
export interface PlacedHookHeader {
  readonly layout: HookHeaderLayout;
  readonly exit: HeaderExit;
}

export interface HeaderFrameInput {
  readonly header: PlacedHookHeader;
  readonly cue: Pick<HookCue, 'image' | 'count' | 'colors'>;
  /** ms since the hook's `visibleFromMs`. */
  readonly localMs: number;
  /** Width of `text` set at `fontPx` in `font`, px. */
  readonly measure: (text: string, fontPx: number) => number;
  readonly font: ThemeFont;
  /**
   * The number font's line ascent and capital height as shares of the em (its hhea and OS/2
   * tables). The painter's line box is taller than the font size, so the digits are centred on
   * the plate from these; absent, the line box is assumed to be the font size tall.
   */
  readonly metrics?: NumberMetrics;
}

export interface NumberMetrics {
  readonly ascentEm: number;
  readonly capHeightEm: number;
}

/**
 * The hook's exit as a local window: from the end of its hold (`anchorEndMs`) to the end of its
 * `out` phase, cut by `visibleToMs`. A template with no `out` phase fades over the last 200 ms.
 */
export function headerExit(schedule: {
  readonly visibleFromMs: number;
  readonly visibleToMs: number;
  readonly anchorEndMs: number;
  readonly endMs: number;
}): HeaderExit {
  const toMs = Math.min(schedule.endMs, schedule.visibleToMs) - schedule.visibleFromMs;
  const fromMs = schedule.anchorEndMs - schedule.visibleFromMs;
  if (toMs - fromMs <= 0) return { fromMs: Math.max(0, toMs - HEADER_FADE_MS), toMs };
  return { fromMs, toMs };
}

const BACK = { kind: 'back-out', overshoot: 1.7 } as const;
const MAX_PEAK = 1.11;

function rawBackPeak(): number {
  let peak = 1;
  for (let i = 0; i <= 200; i += 1) peak = Math.max(peak, ease(BACK, i / 200));
  return peak;
}
const BACK_GAIN = (MAX_PEAK - 1) / Math.max(MAX_PEAK - 1, rawBackPeak() - 1);

/**
 * viz's named `pop` curve (entrances.ts `popScale`, not exported): back-out squeezed so the
 * overshoot never passes 1.11 (the cap), under the 1.12 limit. 0 at p = 0, exactly 1 at p = 1.
 * A copy: keep it in sync with viz entrances.ts popScale.
 */
export function popScale(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return 1;
  return 1 + (ease(BACK, p) - 1) * BACK_GAIN;
}

function exitOpacity(exit: HeaderExit, localMs: number): number {
  if (localMs <= exit.fromMs) return 1;
  if (localMs >= exit.toMs) return 0;
  return (exit.toMs - localMs) / (exit.toMs - exit.fromMs);
}

function imageRef(image: HookImage): string {
  return image.kind === 'emoji' ? `emoji:${image.code}` : image.path;
}

function imageItem(input: HeaderFrameInput, image: HookImage, opacity: number): DisplayItem[] {
  const box = input.header.layout.image;
  if (box === undefined) return [];
  const item: DisplayImage = { kind: 'image', ref: imageRef(image), ...box, opacity };
  if (input.localMs >= HEADER_POP_MS) return [item];
  const scale = popScale(input.localMs / HEADER_POP_MS);
  const originX = box.x + box.width / 2;
  const originY = box.y + box.height / 2;
  return [{ ...item, transform: { scale, originX, originY } }];
}

/** The font that fits the widest string the count shows, and the plate's text width. */
function numberFit(input: HeaderFrameInput, box: HeaderNumberBox, count: HookCount) {
  const widest = countWidth(count, input.measure, box.fontPx);
  const fontPx = fitNumberFont(box, input.header.layout.maxWidth, widest);
  return { fontPx, textWidth: (widest * fontPx) / box.fontPx };
}

/**
 * The line top that centres the digits (baseline − capital height … baseline) on the plate:
 * the baseline sits `ascent` below the line top.
 */
function numberTop(input: HeaderFrameInput, box: HeaderNumberBox, fontPx: number): number {
  const { metrics } = input;
  if (metrics === undefined) return box.top + (box.height - fontPx) / 2;
  return box.top + box.height / 2 + fontPx * (metrics.capHeightEm / 2 - metrics.ascentEm);
}

function countProgress(localMs: number): number {
  return (localMs - HEADER_COUNT_FROM_MS) / (HEADER_COUNT_TO_MS - HEADER_COUNT_FROM_MS);
}

function numberItems(input: HeaderFrameInput, count: HookCount, exit: number): DisplayItem[] {
  const { layout } = input.header;
  const box = layout.number;
  if (box === undefined) return [];
  const opacity = Math.min(1, Math.max(0, input.localMs / HEADER_NUMBER_FADE_MS)) * exit;
  const { fontPx, textWidth } = numberFit(input, box, count);
  if (fontPx < box.minFontPx) return [];
  const { colors } = input.cue;
  const width = textWidth + 2 * box.padX;
  const plate = (colors.plate ?? '#000000') as DisplayColor;
  const color = (colors.accent ?? colors.text ?? '#FFFFFF') as DisplayColor;
  const text = formatCount(countAt(count, countProgress(input.localMs)), count);
  return [
    {
      kind: 'rect',
      x: layout.centreX - width / 2,
      y: box.top,
      width,
      height: box.height,
      fill: plate,
      radius: box.height / 4,
      opacity,
    },
    {
      kind: 'text',
      text,
      x: layout.centreX,
      y: numberTop(input, box, fontPx),
      font: { ...input.font, sizePx: fontPx },
      align: 'center',
      color,
      opacity,
    },
  ];
}

/** The header's display list at `localMs`; empty once the exit has finished. */
export function hookHeaderFrame(input: HeaderFrameInput): DisplayList {
  const exit = exitOpacity(input.header.exit, input.localMs);
  if (exit <= 0 || input.localMs < 0) return { items: [] };
  const { image, count } = input.cue;
  const items: DisplayItem[] = [];
  if (image !== undefined) items.push(...imageItem(input, image, exit));
  if (count !== undefined) items.push(...numberItems(input, count, exit));
  return { items };
}
