import type { Analysis, EditPlan, FaceTrack, PlanIssue } from '@reelsmith/schema';
import type { BeatTrack } from '../domain/auto-motion-beats.js';
import { beatIssues } from '../domain/beat-issues.js';
import { coverIssues } from '../domain/cover-issues.js';
import { craftIssues } from '../domain/craft-issues.js';
import { footageIssues } from '../domain/footage-issues.js';
import { gradeSkinIssues } from '../domain/grade-skin-issues.js';
import { loopIssues } from '../domain/loop-issues.js';
import { openingIssues } from '../domain/opening-issues.js';
import { pacingIssues } from '../domain/pacing-issues.js';
import type { HookPresetInfo, StyleInfo } from '../ports/catalog.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

export interface CraftCheckInput {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly featuredSlot: boolean;
  readonly brandTerms: readonly string[];
  /** The plan style's hook card presets, for the cover check; none skips its position check. */
  readonly hookPresets?: readonly HookPresetInfo[];
  /** Catalogue music tracks, for the cut-on-beat check; none skips it. */
  readonly tracks?: readonly BeatTrack[];
  /** The analysis' face track, for the grade-on-skin check; none skips it. */
  readonly faceTrack?: FaceTrack | undefined;
}

/**
 * Craft, pacing, opening and footage hints, then the cover, loop, beat and grade-on-skin
 * checks: warnings only, never errors.
 */
export function allCraftIssues(input: CraftCheckInput): PlanIssue[] {
  const { plan, analysis } = input;
  return [
    ...craftIssues(input),
    ...pacingIssues({ plan, analysis }),
    ...openingIssues({ plan, analysis }),
    ...footageIssues(plan, analysis),
    ...coverIssues({ plan, hookPresets: input.hookPresets ?? [] }),
    ...loopIssues({ plan, analysis }),
    ...beatIssues({ plan, analysis, tracks: input.tracks ?? [] }),
    ...gradeSkinIssues({ plan, analysis, faceTrack: input.faceTrack }),
  ];
}

/** What plan_edit has in hand when it runs the craft checks. */
export interface PlanCraftCheck {
  readonly deps: { readonly work: Pick<WorkStore, 'loadFaceTrack'> };
  readonly plan: EditPlan;
  readonly stored: { readonly analysis: Analysis };
  readonly terms: readonly { readonly term: string }[];
}

/** plan_edit's craft warnings: the style's facts from the catalogue, the face track loaded once. */
export async function planCraftIssues(
  check: PlanCraftCheck,
  catalogue: { readonly styles: readonly StyleInfo[]; readonly tracks: readonly BeatTrack[] },
): Promise<PlanIssue[]> {
  const { plan, stored } = check;
  const style = catalogue.styles.find((s) => s.id === plan.style.id);
  return allCraftIssues({
    plan,
    analysis: stored.analysis,
    brandTerms: check.terms.map((t) => t.term),
    tracks: catalogue.tracks,
    featuredSlot: hasFeatured(style),
    hookPresets: style?.hookPresets ?? [],
    faceTrack: await check.deps.work.loadFaceTrack(stored.analysis.id),
  });
}

/** The style has a `featured` slot, so craft checks count its big words. */
function hasFeatured(style: StyleInfo | undefined): boolean {
  const schema = style?.slots as { properties?: Record<string, unknown> } | undefined;
  return schema?.properties?.['featured'] !== undefined;
}
