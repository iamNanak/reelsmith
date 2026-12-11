// Research: the proven way to find real B-roll, one button per step, in the method's order.
// The record is saved per clip by the tools, so the user can leave and pick up where they were.
import { section } from '../ui/dom.js';
import type { InspectorCtx } from './context.js';
import { emptyNote } from './context.js';
import { briefSection, loadOnce } from './research-brief.js';
import { candidatesSection } from './research-candidates.js';
import { checkSection } from './research-check.js';
import { downloadSection } from './research-download.js';
import { creditsSection, placeSection } from './research-place.js';
import { researchFor } from './research-state.js';

export function researchTab(ctx: InspectorCtx): HTMLElement[] {
  const analysis = ctx.state.analysis;
  if (analysis === undefined) return [emptyNote('Open a clip first.')];
  const s = researchFor(analysis.id);
  loadOnce(ctx, s);
  if (s.status === 'loading') return [emptyNote('Loading this clip’s research…')];
  return [
    section('1 · Research', briefSection(ctx, s)),
    section('2 · Log the clips you found', candidatesSection(ctx, s)),
    section('3 · Check the moments', checkSection(ctx, s)),
    section('4 · Approve downloads', downloadSection(ctx, s)),
    section('5 · Place on the reel', placeSection(ctx, s)),
    section('6 · Credits', creditsSection(ctx, s)),
  ];
}
