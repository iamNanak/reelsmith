import { toOutputMs, type Timeline } from '@reelsmith/schema';
import { pickEmphasis, withPicks, type EmphasisPick } from '../domain/caption-auto-emphasis.js';
import {
  buildCaptionPagesWith,
  type CaptionPage,
  type PageOptions,
} from '../domain/caption-pages.js';
import type { CaptionUnit } from '../domain/caption-units.js';

export interface SmartPagesInput {
  readonly units: readonly CaptionUnit[];
  /** Width check, line rule and translation segments, as for `buildCaptionPagesWith`. */
  readonly options: Omit<PageOptions, 'breaksMs' | 'clauses'>;
  /** Output ms of hard cuts and shot changes, ascending. */
  readonly breaksMs: readonly number[];
  readonly fillerWords: readonly number[];
}

export interface SmartPages {
  readonly pages: CaptionPage[];
  /** The auto-highlighted words, with why; pages with a hand-picked emphasis have none. */
  readonly picks: readonly EmphasisPick[];
}

/**
 * Caption pages that never cross a hard cut or shot change and prefer to end at a clause, with
 * one auto-picked highlight on each page that has none by hand. The picks never change which
 * words a page holds; pages are built again only so their units carry the emphasis.
 */
export function buildSmartPages(input: SmartPagesInput): SmartPages {
  const options = { ...input.options, breaksMs: input.breaksMs, clauses: true };
  const pages = buildCaptionPagesWith(input.units, options);
  const fillers = new Set(input.fillerWords);
  const picks = pickEmphasis({ pages: pages.map((page) => page.lines.flat()), fillers });
  if (picks.length === 0) return { pages, picks };
  return { pages: buildCaptionPagesWith(withPicks(input.units, picks), options), picks };
}

/**
 * The output ms of the cuts and of each shot change (source ms) that lands inside a kept
 * stretch, ascending and once each.
 */
export function captionBreaks(
  timeline: Timeline,
  sources: { readonly cutsMs: readonly number[]; readonly shotChangesMs?: readonly number[] },
): number[] {
  const shots = (sources.shotChangesMs ?? []).flatMap((sourceMs) => {
    const output = toOutputMs(timeline, sourceMs);
    return output === undefined || output <= 0 ? [] : [output];
  });
  return [...new Set([...sources.cutsMs, ...shots])].sort((a, b) => a - b);
}
