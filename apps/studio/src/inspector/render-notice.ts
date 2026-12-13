// What Export says about the latest render: the button's label and a lasting note when the
// render failed or was cancelled (QA H3: the failure lived only in a 6 s toast, then Export
// read "Nothing rendered yet." as if nothing had happened).
import type { RenderState } from '../store.js';

export interface RenderNotice {
  readonly button: string;
  /** Try again forces a new copy because the failed attempt did (Render again). */
  readonly again?: boolean;
  /** A note under the button; `alert` when it reports a failure. */
  readonly note?: { readonly text: string; readonly alert: boolean };
}

/** The notice for `render` while `planId` is the plan on screen. */
export function renderNotice(
  render: Pick<RenderState, 'status' | 'error' | 'attemptPlanId' | 'attemptForce'>,
  planId: string | undefined,
): RenderNotice {
  if (render.status === 'running') return { button: 'Rendering…' };
  // An edit since then: the old failure says nothing about this plan.
  const thisPlan = render.attemptPlanId !== undefined && render.attemptPlanId === planId;
  if (render.status === 'failed' && thisPlan) {
    const text = `The last render failed: ${render.error ?? 'unknown error'}`;
    return {
      button: 'Try again',
      again: render.attemptForce === true,
      note: { text, alert: true },
    };
  }
  if (render.status === 'cancelled' && thisPlan) {
    return { button: 'Render now', note: { text: 'The last render was cancelled.', alert: false } };
  }
  return { button: 'Render now' };
}
