import type { BrollWindow, Candidate, DownloadItem } from './broll-research.js';

/** Typical video-only bitrates (bits per second) by height, for size estimates. */
const BITRATE_BY_HEIGHT: readonly (readonly [number, number])[] = [
  [360, 600_000],
  [480, 1_000_000],
  [720, 2_500_000],
  [1080, 5_000_000],
  [1440, 10_000_000],
  [2160, 20_000_000],
];

const PROXY_HEIGHT = 360;
/** Padding around each picked window so keyframe-accurate cuts still cover it. */
const PAD_SEC = 0.5;
/** Windows of one video closer than this come down as one section. */
const JOIN_GAP_SEC = 2;

function bitrateFor(height: number): number {
  const row = BITRATE_BY_HEIGHT.find(([h]) => h >= height) ?? BITRATE_BY_HEIGHT.at(-1);
  return row?.[1] ?? 5_000_000;
}

export function estimateBytes(seconds: number, height: number): number {
  return Math.round((seconds * bitrateFor(height)) / 8);
}

function slug(text: string): string {
  const words = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
  return words.slice(0, 32).replace(/-$/u, '') || 'clip';
}

const secs = (n: number) => n.toFixed(1);

/** Whole low-res copies of web candidates to pick moments on; local files need none. */
export function proxyItems(candidates: readonly Candidate[]): DownloadItem[] {
  return candidates.map((c): DownloadItem => {
    if (c.platform === 'file') return onDisk(c);
    const est =
      c.durationSec === undefined
        ? {}
        : { estimatedBytes: estimateBytes(c.durationSec, PROXY_HEIGHT) };
    return {
      fileName: `${c.id}-${slug(c.title)}-proxy`,
      candidate: c.id,
      source: c.source,
      kind: 'proxy',
      height: PROXY_HEIGHT,
      ...est,
    };
  });
}

function onDisk(c: Candidate): DownloadItem {
  return {
    fileName: c.source,
    candidate: c.id,
    source: c.source,
    kind: 'on-disk',
    height: 0,
    estimatedBytes: 0,
  };
}

interface Span {
  readonly from: number;
  readonly to: number;
}

function joinSpans(windows: readonly BrollWindow[]): Span[] {
  const spans = windows
    .map((w) => ({ from: Math.max(0, w.inSec - PAD_SEC), to: w.outSec + PAD_SEC }))
    .sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const span of spans) {
    const last = out.at(-1);
    if (last !== undefined && span.from - last.to <= JOIN_GAP_SEC) {
      out[out.length - 1] = { from: last.from, to: Math.max(last.to, span.to) };
    } else out.push(span);
  }
  return out;
}

/**
 * Only the seconds the passed windows use, per video, padded and joined, at `height`. Local
 * files are listed as already on disk. Nothing here downloads.
 */
export function sectionItems(req: {
  readonly candidates: readonly Candidate[];
  readonly windows: readonly BrollWindow[];
  readonly height: number;
}): DownloadItem[] {
  const passed = req.windows.filter((w) => w.verdict === 'pass');
  return req.candidates.flatMap((c) => {
    const mine = passed.filter((w) => w.candidate === c.id);
    if (mine.length === 0) return [];
    if (c.platform === 'file') return [onDisk(c)];
    return joinSpans(mine).map((span): DownloadItem => ({
      fileName: `${c.id}-${slug(c.title)}_${secs(span.from)}-${secs(span.to)}`,
      candidate: c.id,
      source: c.source,
      kind: 'section',
      fromSec: span.from,
      toSec: span.to,
      height: req.height,
      estimatedBytes: estimateBytes(span.to - span.from, req.height),
    }));
  });
}

export function totalBytes(items: readonly DownloadItem[]): number | undefined {
  if (items.some((i) => i.estimatedBytes === undefined)) return undefined;
  return items.reduce((sum, i) => sum + (i.estimatedBytes ?? 0), 0);
}

export function megabytes(bytes: number | undefined): string {
  return bytes === undefined ? 'size unknown' : `~${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** One line per item, as the user sees it before approving. */
export function approvalLine(item: DownloadItem): string {
  const span =
    item.fromSec === undefined ? '' : ` ${secs(item.fromSec)}–${secs(item.toSec ?? 0)} s`;
  if (item.kind === 'on-disk')
    return `${item.candidate}: ${item.source} (on disk, nothing to download)`;
  const what =
    item.kind === 'proxy'
      ? `whole video at ${String(item.height)}p`
      : `${String(item.height)}p${span}`;
  return `${item.fileName} ← ${item.source} (${what}, ${megabytes(item.estimatedBytes)})`;
}
