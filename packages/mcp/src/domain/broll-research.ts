/** Where a beat sits in the reel: the opening, a spoken claim, or a line that only sets the scene. */
export type BeatRole = 'hook' | 'claim' | 'context';

/** A number spoken on a beat; it goes on screen only with its source. */
export interface SpokenNumber {
  readonly text: string;
  /** Transcript index of the number word. */
  readonly word: number;
}

/** What must be on screen for a beat to prove its line. */
export interface MustShow {
  /** The claimed thing itself (a product, a film, a company, a person). */
  readonly thing: string;
  /** The thing is a name (a product, film, company), not just a noun from the line. */
  readonly named: boolean;
  /** The action being spoken, shown happening; empty when the line has none. */
  readonly verb: string;
  readonly numbers: readonly SpokenNumber[];
}

export interface ResearchBeat {
  /** `r1`, `r2`… in time order. */
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  /** Output ms (after the plan's cuts). */
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly role: BeatRole;
  readonly mustShow: MustShow;
}

/** Search tiers in the order the method runs them. */
export type SearchTier = 'trending' | 'official' | 'creators' | 'receipts';

export interface SearchTask {
  /** `s1`, `s2`… in the order to run them. */
  readonly id: string;
  readonly tier: SearchTier;
  readonly platform: 'x' | 'youtube' | 'web' | 'news' | 'reddit';
  readonly query: string;
  /** Beats this search feeds; empty for reel-wide searches. */
  readonly beats: readonly string[];
  readonly lookFor: string;
}

export type CandidatePlatform = 'x' | 'youtube' | 'reddit' | 'news' | 'web' | 'file';

/** What a candidate may do on its beat. */
export type CandidateUse = 'claim' | 'scene-only';

export type CandidateFlag =
  'stale' | 'date-unknown' | 'reused-source' | 'same-character' | 'hook-not-trending';

export interface Candidate {
  /** `c1`, `c2`… in the order logged. */
  readonly id: string;
  readonly beat: string;
  readonly platform: CandidatePlatform;
  /** A public URL, or the absolute path of a file in the user's B-roll folder. */
  readonly source: string;
  /** Same video under different URLs shares a key (YouTube id, X status id, file path). */
  readonly sourceKey: string;
  readonly creator: string;
  readonly title: string;
  /** Why this proves the beat's claim, in the agent's words. */
  readonly proves: string;
  /** The agent watched it and it shows the claimed effect itself. */
  readonly showsClaim: boolean;
  /** ISO day; absent when the agent could not find it (UNKNOWN, never assumed fresh). */
  readonly publishedAt?: string;
  readonly durationSec?: number;
  /** On-screen characters or subjects, for the no-repeat rule. */
  readonly characters: readonly string[];
  readonly use: CandidateUse;
  readonly flags: readonly CandidateFlag[];
  readonly notes: readonly string[];
}

/** Part of the source frame the crop must stay inside, as fractions (0..1). */
export interface CropRegion {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export type WindowVerdict = 'pass' | 'needs-eyes' | 'reject';

/** One picked moment of a candidate for one beat, with its QC result. */
export interface BrollWindow {
  /** `w1`, `w2`… */
  readonly id: string;
  readonly candidate: string;
  readonly beat: string;
  /** Source seconds. */
  readonly inSec: number;
  readonly outSec: number;
  /** Where the crop sits after QC (letterbox and banners trimmed). */
  readonly region: CropRegion;
  /** Horizontal centre of the crop, 0..1. */
  readonly cx: number;
  /** Output size of the B-roll box, e.g. 1080×810 for the house 4:3 crop. */
  readonly size: readonly [number, number];
  /** Upscale from the high-res source to the box; above 1.3 is rejected. */
  readonly scale: number;
  readonly verdict: WindowVerdict;
  readonly problems: readonly string[];
  /** Trims applied and hints, not reasons to reject. */
  readonly notes: readonly string[];
}

/** One line of the list the user approves before anything is downloaded. */
export interface DownloadItem {
  readonly fileName: string;
  readonly candidate: string;
  readonly source: string;
  readonly kind: 'proxy' | 'section' | 'on-disk';
  /** Source seconds of the section; absent for a whole proxy. */
  readonly fromSec?: number;
  readonly toSec?: number;
  readonly height: number;
  /** Estimate from typical bitrates; undefined when the length is unknown. */
  readonly estimatedBytes?: number;
}

export interface ApprovalList {
  readonly kind: 'proxy' | 'sections';
  readonly items: readonly DownloadItem[];
  readonly token: string;
}

export interface DownloadedFile {
  readonly fileName: string;
  readonly candidate: string;
  readonly kind: 'proxy' | 'section' | 'on-disk';
  readonly path: string;
  readonly fromSec?: number;
  readonly toSec?: number;
}

/** Whether a downloaded file holds a window: the user's own file, or a section around it. */
export function holds(
  file: DownloadedFile,
  window: { readonly candidate: string; readonly inSec: number; readonly outSec: number },
): boolean {
  if (file.candidate !== window.candidate) return false;
  if (file.kind === 'on-disk') return true;
  if (file.kind !== 'section') return false;
  return (file.fromSec ?? 0) <= window.inSec && window.outSec <= (file.toSec ?? Infinity);
}

/** Everything one reel's B-roll research has gathered, saved between calls. */
export interface ResearchRecord {
  readonly version: 1;
  readonly id: string;
  readonly analysisId: string;
  readonly planId?: string;
  readonly topic: string;
  readonly subjects: readonly string[];
  /** ISO day the research started; staleness is measured from it. */
  readonly day: string;
  readonly beats: readonly ResearchBeat[];
  readonly tasks: readonly SearchTask[];
  readonly candidates: readonly Candidate[];
  readonly windows: readonly BrollWindow[];
  readonly approval?: ApprovalList;
  readonly downloads: readonly DownloadedFile[];
}

/** The method's goals for one reel. */
export const RESEARCH_GOALS = {
  /** Distinct real clips per reel. */
  distinctClips: 12,
  /** The opening that must be real, trending footage. */
  realOpeningMs: 5_000,
  /** Largest upscale before a clip turns soft. */
  maxScale: 1.3,
  /** Footage older than this is flagged stale. */
  staleDays: 90,
  /** A hook clip should be from this week or so. */
  trendingDays: 14,
} as const;

export function researchIdFromHash(hex: string): string {
  return `rr-${hex.slice(0, 12)}`;
}

/** Whole days from `from` to `to` (ISO days); undefined when either is not a date. */
export function daysBetween(from: string, to: string): number | undefined {
  const a = Date.parse(from.slice(0, 10));
  const b = Date.parse(to.slice(0, 10));
  if (Number.isNaN(a) || Number.isNaN(b)) return undefined;
  return Math.round((b - a) / 86_400_000);
}
