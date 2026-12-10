import { easedProgress } from '../domain/motion.js';
import type { FrameContext } from '../domain/template.js';

/** How long one item of a sequence takes to appear. */
export const REVEAL_MS = 300;

/** When item `index` of `count` starts appearing: spread so the last is fully in at settle time. */
export function revealStart(ctx: FrameContext, index: number, count: number): number {
  if (count <= 1) return 0;
  const lastStart = Math.max(0, ctx.motion.settleMs - REVEAL_MS);
  return (lastStart * index) / (count - 1);
}

/** 0..1: how far item `index` of `count` has appeared, eased out. */
export function revealProgress(ctx: FrameContext, index: number, count: number): number {
  const start = revealStart(ctx, index, count);
  return easedProgress(ctx.motion.localMs, start, start + REVEAL_MS);
}

/** The newest item that has started appearing. */
export function newestRevealed(ctx: FrameContext, count: number): number {
  let newest = 0;
  for (let i = 0; i < count; i++) {
    if (ctx.motion.localMs >= revealStart(ctx, i, count)) newest = i;
  }
  return newest;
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
