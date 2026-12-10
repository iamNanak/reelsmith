import { easedProgress, type SpokenWord } from '../domain/motion.js';
import type { FrameContext } from '../domain/template.js';

/** How long one item of a sequence takes to appear. */
const REVEAL_MS = 300;

/** When item `index` of `count` starts appearing: spread so the last is fully in at settle time. */
function revealStart(ctx: FrameContext, index: number, count: number): number {
  if (count <= 1) return 0;
  const lastStart = Math.max(0, ctx.motion.settleMs - REVEAL_MS);
  return (lastStart * index) / (count - 1);
}

/** 0..1: how far an item that starts appearing at `startMs` has appeared, eased out. */
export function progressFrom(ctx: FrameContext, startMs: number): number {
  return easedProgress(ctx.motion.localMs, startMs, startMs + REVEAL_MS);
}

/** 0..1: how far item `index` of `count` has appeared, eased out. */
export function revealProgress(ctx: FrameContext, index: number, count: number): number {
  return progressFrom(ctx, revealStart(ctx, index, count));
}

/** The newest item that has started appearing, given when each starts. */
export function newestStarted(ctx: FrameContext, starts: readonly number[]): number {
  let newest = 0;
  starts.forEach((start, i) => {
    if (ctx.motion.localMs >= start) newest = i;
  });
  return newest;
}

/** The newest item that has started appearing. */
export function newestRevealed(ctx: FrameContext, count: number): number {
  const starts = Array.from({ length: count }, (_, i) => revealStart(ctx, i, count));
  return newestStarted(ctx, starts);
}

/** Lower-cased letters and digits only, so "Hook," matches "hook". */
function wordKey(text: string): string {
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * When each item's first word is heard (ms from the visual's start), matched in order from the
 * previous match; undefined for an item whose word is not heard.
 */
export function spokenStarts(
  items: readonly string[],
  spoken: readonly SpokenWord[],
): (number | undefined)[] {
  const keys = spoken.map((word) => wordKey(word.text));
  let from = 0;
  return items.map((item) => {
    const first = item
      .split(/\s+/u)
      .map(wordKey)
      .find((key) => key !== '');
    const at = first === undefined ? -1 : keys.indexOf(first, from);
    if (at < 0) return undefined;
    from = at + 1;
    return spoken[at]?.startMs;
  });
}

/** When each item starts appearing: as its first word is spoken, else evenly spread. */
export function itemStarts(ctx: FrameContext, items: readonly string[]): number[] {
  const heard = spokenStarts(items, ctx.motion.spoken ?? []);
  return heard.map((ms, index) => ms ?? revealStart(ctx, index, items.length));
}

/** A TOO_DENSE issue: the content needs more room than the layout's box has. */
export function reportTooDense(ctx: FrameContext, path: string, what: string): void {
  ctx.report({
    severity: 'error',
    code: 'TOO_DENSE',
    path,
    message: `${what} do not fit in the ${ctx.layout} area of a ${String(ctx.size.width)}x${String(ctx.size.height)} frame`,
    hint: 'Use fewer or shorter items, drop the title, or use layout "full-screen".',
  });
}
