import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import { graphemeCount } from './scripts.js';
import { planFit, type MeasureCueText } from './text-fit.js';

/**
 * Breaks a hook card's text into at most `maxLines` lines that share one font size. Fewest
 * lines that fit at the designed size win; among those, the most balanced break (narrowest
 * widest line), so "3 MISTAKES I MADE AS A NEW RUNNER" reads "3 MISTAKES I MADE / AS A NEW
 * RUNNER". When nothing fits, the most balanced layout of all shrinks (never grows) to the
 * floor, and is still drawn there with a HOOK_TEXT_OVERFLOW warning. Words are never broken.
 * Pure and deterministic: the same text and font give the same lines on every OS.
 */
export interface HookLinesInput {
  /** Agent-written text; `\n` forces a break. */
  readonly text: string;
  /** Most lines the card has (`slot:line-1..N`), at most 3. */
  readonly maxLines: number;
  /** Width each line must fit, in design px. */
  readonly fitWidthPx: number;
  /** The template's designed font size; never grown. */
  readonly designedPx: number;
  /** Smallest size to shrink to (see `fitFloor`). */
  readonly floorPx: number;
  /** The line layers draw all caps (Lottie `ca: 1`): measure the upper-cased text (ß → SS). */
  readonly uppercase: boolean;
  /** Lottie font name of the line layers, passed to `measure`. */
  readonly fontName: string;
  /** Lottie tracking `tr` / 1000 (em per grapheme); default 0. */
  readonly trackingEm?: number;
  readonly measure: MeasureCueText;
  /** Plan path for issues; default `style.slots.hook.text`. */
  readonly path?: string;
}

export interface HookLines {
  /** Lines as written (not upper-cased): the line layers' `ca` upper-cases them when drawn. */
  readonly lines: readonly string[];
  /** One size shared by every line. */
  readonly sizePx: number;
  /** Each line's drawn width at `sizePx`, in design px (sizes `box:` pills). */
  readonly widthsPx: readonly number[];
  /** HOOK_TEXT_OVERFLOW warning when even the floor is too wide. */
  readonly issues: readonly PlanIssue[];
}

type Layout = readonly string[];

const LINE_BREAK = /\r\n|\r|\n/u;
const SPACES = /\s+/u;
const DEFAULT_PATH = 'style.slots.hook.text';

/** Forced lines, each as its words; blank forced lines are dropped. */
function forcedSegments(text: string): string[][] {
  return text
    .split(LINE_BREAK)
    .map((segment) => segment.split(SPACES).filter((word) => word !== ''))
    .filter((words) => words.length > 0);
}

/** Lines the agent forced with `\n` (blank ones dropped): the fewest lines the card needs. */
export function forcedLineCount(text: string): number {
  return forcedSegments(text).length;
}

/** Every way to cut `words` into `count` non-empty runs, in order. */
function splitsInto(words: readonly string[], count: number): string[][] {
  if (count === 1) return [[words.join(' ')]];
  const splits: string[][] = [];
  for (let end = 1; end <= words.length - count + 1; end += 1) {
    const head = words.slice(0, end).join(' ');
    for (const rest of splitsInto(words.slice(end), count - 1)) splits.push([head, ...rest]);
  }
  return splits;
}

/** Every layout of the forced segments using at most `budget` lines, in a fixed order. */
function layoutsOf(segments: readonly (readonly string[])[], budget: number): Layout[] {
  const [first, ...rest] = segments;
  if (first === undefined) return [[]];
  const layouts: Layout[] = [];
  const most = Math.min(first.length, budget - rest.length);
  for (let count = 1; count <= most; count += 1) {
    for (const head of splitsInto(first, count)) {
      for (const tail of layoutsOf(rest, budget - count)) layouts.push([...head, ...tail]);
    }
  }
  return layouts;
}

/** Drawn width of one line, memoised per line and size. */
function lineMeasurer(input: HookLinesInput): (line: string, sizePx: number) => number {
  const cache = new Map<string, number>();
  const tracking = input.trackingEm ?? 0;
  return (line, sizePx) => {
    const key = `${String(sizePx)}|${line}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const drawn = input.uppercase ? line.toUpperCase() : line;
    const width =
      input.measure({ text: drawn, fontName: input.fontName, sizePx }) +
      tracking * sizePx * graphemeCount(drawn);
    cache.set(key, width);
    return width;
  };
}

/** The layout with the narrowest widest line; ties keep the earlier (fewer lines first). */
function mostBalanced(
  layouts: readonly Layout[],
  widest: (layout: Layout) => number,
): { layout: Layout; widthPx: number } | undefined {
  let best: { layout: Layout; widthPx: number } | undefined;
  for (const layout of layouts) {
    const widthPx = widest(layout);
    if (best === undefined || widthPx < best.widthPx) best = { layout, widthPx };
  }
  return best;
}

/** The fewest lines that fit at the designed size, balanced; undefined when none fit. */
function fittingLayout(
  layouts: readonly Layout[],
  widest: (layout: Layout) => number,
  fitWidthPx: number,
): Layout | undefined {
  const counts = [...new Set(layouts.map((layout) => layout.length))].sort((a, b) => a - b);
  for (const count of counts) {
    const fitting = layouts.filter(
      (layout) => layout.length === count && widest(layout) <= fitWidthPx,
    );
    const best = mostBalanced(fitting, widest);
    if (best !== undefined) return best.layout;
  }
  return undefined;
}

function tooManyLines(input: HookLinesInput, forced: number): PlanIssue {
  return {
    severity: 'error',
    code: 'HOOK_TEXT_TOO_LONG',
    path: input.path ?? DEFAULT_PATH,
    message: `The hook text has ${String(forced)} forced lines but the card holds at most ${String(input.maxLines)}.`,
    hint: `Use at most ${String(input.maxLines - 1)} line breaks (\\n), or shorten the text.`,
  };
}

function overflowIssue(input: HookLinesInput, sizePx: number): PlanIssue {
  return {
    severity: 'warning',
    code: 'HOOK_TEXT_OVERFLOW',
    path: input.path ?? DEFAULT_PATH,
    message: `"${input.text}" is too wide for the hook card even at ${String(Math.round(sizePx))} px in ${String(input.maxLines)} lines, so it may run past the card.`,
    hint: 'Shorten the hook text or split a very long word.',
  };
}

/** Chooses the lines, the shared size and each line's width for a hook card. */
export function breakHookLines(input: HookLinesInput): Result<HookLines, PlanIssue> {
  const segments = forcedSegments(input.text);
  if (segments.length > input.maxLines) return err(tooManyLines(input, segments.length));
  const widthOf = lineMeasurer(input);
  const widestAt = (sizePx: number) => (layout: Layout) =>
    Math.max(0, ...layout.map((line) => widthOf(line, sizePx)));
  const layouts = layoutsOf(segments, input.maxLines);
  const atDesigned = widestAt(input.designedPx);
  const fitting = fittingLayout(layouts, atDesigned, input.fitWidthPx);
  const layout = fitting ?? mostBalanced(layouts, atDesigned)?.layout ?? [];
  const plan =
    fitting === undefined && layout.length > 0
      ? planFit({
          designedPx: input.designedPx,
          boxPx: input.fitWidthPx,
          floorPx: input.floorPx,
          widthAt: (sizePx) => widestAt(sizePx)(layout),
        })
      : { sizePx: input.designedPx, overflow: false };
  return ok({
    lines: layout,
    sizePx: plan.sizePx,
    widthsPx: layout.map((line) => widthOf(line, plan.sizePx)),
    issues: plan.overflow ? [overflowIssue(input, plan.sizePx)] : [],
  });
}
