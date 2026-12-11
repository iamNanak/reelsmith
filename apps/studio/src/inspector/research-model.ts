// The research panel's pure parts: the saved record's shape (as the MCP tools write it), plain
// words for tiers and flags, search links, coverage, and the tool arguments built from forms.
import type { LabelledImage } from '../feature-api.js';

export interface RBeat {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly role: 'hook' | 'claim' | 'context';
  readonly mustShow: {
    readonly thing: string;
    readonly verb: string;
    readonly numbers: readonly { readonly text: string }[];
  };
}

export type Tier = 'trending' | 'official' | 'creators' | 'receipts';

export interface RTask {
  readonly id: string;
  readonly tier: Tier;
  readonly platform: 'x' | 'youtube' | 'web' | 'news' | 'reddit';
  readonly query: string;
  readonly beats: readonly string[];
  readonly lookFor: string;
}

export interface RCandidate {
  readonly id: string;
  readonly beat: string;
  readonly platform: string;
  readonly source: string;
  readonly sourceKey: string;
  readonly creator: string;
  readonly title: string;
  readonly proves: string;
  readonly publishedAt?: string;
  readonly use: 'claim' | 'scene-only';
  readonly flags: readonly string[];
  readonly notes: readonly string[];
}

export interface RWindow {
  readonly id: string;
  readonly candidate: string;
  readonly beat: string;
  readonly inSec: number;
  readonly outSec: number;
  readonly cx: number;
  readonly scale: number;
  readonly verdict: 'pass' | 'needs-eyes' | 'reject';
  readonly problems: readonly string[];
  readonly notes: readonly string[];
}

export interface RItem {
  readonly fileName: string;
  readonly candidate: string;
  readonly source: string;
  readonly kind: 'proxy' | 'section' | 'on-disk';
  readonly fromSec?: number;
  readonly toSec?: number;
  readonly estimatedBytes?: number;
}

export interface RApproval {
  readonly kind: 'proxy' | 'sections';
  readonly items: readonly RItem[];
  readonly token: string;
}

interface RDownload {
  readonly fileName: string;
  readonly candidate: string;
  readonly kind: 'proxy' | 'section' | 'on-disk';
  readonly path: string;
}

export interface RRecord {
  readonly id: string;
  readonly analysisId: string;
  readonly topic: string;
  readonly subjects: readonly string[];
  readonly day: string;
  readonly beats: readonly RBeat[];
  readonly tasks: readonly RTask[];
  readonly candidates: readonly RCandidate[];
  readonly windows: readonly RWindow[];
  readonly approval?: RApproval;
  readonly downloads: readonly RDownload[];
}

/** The method's search order: X this week, then official, creators, then news and receipts. */
export const TIERS: readonly { tier: Tier; label: string }[] = [
  { tier: 'trending', label: 'X this week' },
  { tier: 'official', label: 'Official channels and demos' },
  { tier: 'creators', label: 'Creators and comparisons' },
  { tier: 'receipts', label: 'News and receipts' },
];

export const ROLE_WORDS: Readonly<Record<RBeat['role'], string>> = {
  hook: 'Hook (first 5 s)',
  claim: 'Claim',
  context: 'Context',
};

const FLAG_WORDS: Readonly<Record<string, string>> = {
  'scene-only': 'Scene only: does not show the claim',
  stale: 'Old: over 90 days',
  'date-unknown': 'No date found',
  'reused-source': 'Same video as another beat',
  'same-character': 'Same person or character as another beat',
  'hook-not-trending': 'Hook clip not from the last 2 weeks',
};

/** The tool's flags in plain words; scene-only footage leads, since it cannot carry a claim. */
export function flagWords(c: RCandidate): string[] {
  const flags = c.use === 'scene-only' ? ['scene-only', ...c.flags] : [...c.flags];
  return flags.map((f) => FLAG_WORDS[f] ?? f);
}

export function tasksInOrder(tasks: readonly RTask[]): RTask[] {
  const rank = (t: RTask) => TIERS.findIndex((x) => x.tier === t.tier);
  return [...tasks].sort((a, b) => rank(a) - rank(b));
}

/** Opens the search on the site itself; the Studio never searches on its own. */
export function searchUrl(task: Pick<RTask, 'platform' | 'query'>): string {
  const q = encodeURIComponent(task.query);
  switch (task.platform) {
    case 'x':
      return `https://x.com/search?q=${q}&f=live`;
    case 'youtube':
      return `https://www.youtube.com/results?search_query=${q}`;
    case 'reddit':
      return `https://www.reddit.com/search/?q=${q}`;
    case 'news':
      return `https://news.google.com/search?q=${q}`;
    default:
      return `https://www.google.com/search?q=${q}`;
  }
}

export function mustShowLines(beat: RBeat): string[] {
  const { thing, verb, numbers } = beat.mustShow;
  const lines = [
    thing === '' ? '' : `The thing itself: ${thing}`,
    verb === '' ? '' : `Being done: ${verb}`,
    ...numbers.map((n) => `The number ${n.text}, with its source`),
  ].filter((line) => line !== '');
  return lines.length === 0 ? ['Only the scene'] : lines;
}

/** Same rule as the tool's coverage line: distinct videos, and a real trending hook. */
export function coverage(record: RRecord): {
  distinct: number;
  goal: number;
  hookReady: boolean;
  claimBeatsWithout: string[];
} {
  const { beats, candidates } = record;
  const proven = new Set(candidates.filter((c) => c.use === 'claim').map((c) => c.beat));
  const hooks = new Set(beats.filter((b) => b.role === 'hook').map((b) => b.id));
  const hookReady = candidates.some(
    (c) =>
      hooks.has(c.beat) &&
      c.use === 'claim' &&
      !c.flags.includes('hook-not-trending') &&
      !c.flags.includes('date-unknown'),
  );
  return {
    distinct: new Set(candidates.map((c) => c.sourceKey)).size,
    goal: 12,
    hookReady,
    claimBeatsWithout: beats
      .filter((b) => b.role === 'claim' && !proven.has(b.id))
      .map((b) => b.id),
  };
}

/** The file to pick moments on: the user's own file, else a downloaded low-res copy. */
export function footageOf(record: RRecord, c: RCandidate): string | undefined {
  if (c.platform === 'file') return c.source;
  return record.downloads.find((d) => d.candidate === c.id && d.kind === 'proxy')?.path;
}

/** The three stills check_broll_window labelled "w1 first (…)", "w1 mid (…)", "w1 last (…)". */
export function stillsOf(images: readonly LabelledImage[], windowId: string): LabelledImage[] {
  return images.filter((img) => img.label.startsWith(`${windowId} `));
}

export function sizeText(bytes: number | undefined): string {
  if (bytes === undefined) return 'size unknown';
  const mb = bytes / 1_000_000;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${String(Math.max(1, Math.round(mb)))} MB`;
}

export function totalSize(items: readonly RItem[]): string {
  const known = items.filter((i) => i.estimatedBytes !== undefined);
  const sum = known.reduce((n, i) => n + (i.estimatedBytes ?? 0), 0);
  const text = sizeText(known.length === 0 ? undefined : sum);
  return known.length < items.length && known.length > 0 ? `${text} or more` : text;
}

export function itemWords(item: RItem): string {
  if (item.kind === 'on-disk') return 'Already on this computer';
  if (item.kind === 'proxy') return 'Low-res copy to pick moments on';
  return `Section ${(item.fromSec ?? 0).toFixed(1)}–${(item.toSec ?? 0).toFixed(1)} s`;
}

export function count(n: number, noun: string): string {
  return `${String(n)} ${noun}${n === 1 ? '' : 's'}`;
}
