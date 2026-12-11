import type { Visual } from '@reelsmith/schema';
import { WIDE_BOX } from './broll-crop.js';
import {
  type BrollWindow,
  type CropRegion,
  type DownloadedFile,
  holds,
  RESEARCH_GOALS,
  type ResearchRecord,
} from './broll-research.js';

/** A window ready for the director: its visual, and the crop the white stage should use. */
export interface PlacedWindow {
  readonly window: string;
  readonly visual: Visual;
  /** Where in the source frame to crop and the box it fills (1080×810 for wide footage). */
  readonly crop: {
    readonly region: CropRegion;
    readonly cx: number;
    readonly size: readonly [number, number];
  };
}

export interface Placement {
  readonly placed: readonly PlacedWindow[];
  /** Passed windows with no file on disk yet (download them first). */
  readonly missing: readonly string[];
  readonly distinctClips: number;
  readonly openingReal: boolean;
  readonly warnings: readonly string[];
}

function fileFor(w: BrollWindow, files: readonly DownloadedFile[]): DownloadedFile | undefined {
  return files.find((f) => holds(f, w));
}

/** A beat's words shared out across its windows, in order. */
function wordSpan(beat: { startWord: number; endWord: number }, k: number, n: number) {
  const count = beat.endWord - beat.startWord + 1;
  const start = beat.startWord + Math.floor((k * count) / n);
  const end = beat.startWord + Math.floor(((k + 1) * count) / n) - 1;
  return { startWord: start, endWord: Math.max(start, end) };
}

function visualOf(
  w: BrollWindow,
  file: DownloadedFile,
  words: { startWord: number; endWord: number },
): Visual {
  const offset = file.kind === 'section' ? (file.fromSec ?? 0) : 0;
  const wide = w.size[0] === WIDE_BOX[0] && w.size[1] === WIDE_BOX[1];
  return {
    id: `broll-${String(words.startWord)}`,
    template: 'video',
    anchor: words,
    layout: wide ? 'split' : 'full-screen',
    data: { video: file.path, startMs: Math.max(0, Math.round((w.inSec - offset) * 1000)) },
    theme: 'style-default',
  };
}

function checks(record: ResearchRecord, placed: readonly PlacedWindow[]) {
  const used = new Set(placed.map((p) => p.window));
  const windows = record.windows.filter((w) => used.has(w.id));
  const keys = new Set(
    windows.map(
      (w) => record.candidates.find((c) => c.id === w.candidate)?.sourceKey ?? w.candidate,
    ),
  );
  const hooks = new Set(record.beats.filter((b) => b.role === 'hook').map((b) => b.id));
  const openingReal = windows.some((w) => hooks.has(w.beat));
  const warnings = [
    ...(openingReal
      ? []
      : ['no real footage in the first 5 s: find a trending clip for the hook beats']),
    ...(keys.size < RESEARCH_GOALS.distinctClips
      ? [
          `${String(keys.size)} distinct clips; the method aims for ${String(RESEARCH_GOALS.distinctClips)}`,
        ]
      : []),
  ];
  return { distinctClips: keys.size, openingReal, warnings };
}

/**
 * The passed windows as `video` visuals on their beats' words, played from the picked moment
 * of the downloaded section (or the user's own file). Wide footage takes the split top until
 * the white stage lands; the crop it should use travels beside each visual.
 */
export function placeWindows(record: ResearchRecord): Placement {
  const placed: PlacedWindow[] = [];
  const missing: string[] = [];
  for (const beat of record.beats) {
    const mine = record.windows.filter((w) => w.beat === beat.id && w.verdict === 'pass');
    mine.forEach((w, k) => {
      const file = fileFor(w, record.downloads);
      if (file === undefined) {
        missing.push(w.id);
        return;
      }
      const visual = visualOf(w, file, wordSpan(beat, k, mine.length));
      placed.push({ window: w.id, visual, crop: { region: w.region, cx: w.cx, size: w.size } });
    });
  }
  return { placed, missing, ...checks(record, placed) };
}
