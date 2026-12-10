/** A stubbed ReelEngines for the real ReelRenderer adapter's tests. */
import { ok, type RenderReport } from '@reelsmith/schema';
import type { ReelEngines } from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

export interface Sink {
  aborted: number;
  abort(): Promise<void>;
}

export function report(outputPath: string): RenderReport {
  return {
    version: 1,
    outputPath,
    durationMs: 1000,
    frameRate: { num: 30, den: 1 },
    frames: 30,
    captionEvents: [],
    cueEvents: [],
    stageMs: { render: 1 },
    issues: [],
  };
}

interface Stub {
  readonly engines: ReelEngines<string, Sink>;
  readonly sink: Sink;
  readonly calls: string[];
  readonly removed: string[];
}

/** The first kept word gets 🔥, then every override as given. */
const stubPops: ReelEngines<string, Sink>['emojiPops'] = (words, overrides) => [
  ...words.slice(0, 1).map((w) => ({ word: w.i, atMs: w.output.startMs, emoji: '1f525' })),
  ...overrides.map((o) => ({ word: o.word, atMs: 0, emoji: o.emoji ?? '' })),
];

export function stub(over: Partial<ReelEngines<string, Sink>> = {}): Stub {
  const calls: string[] = [];
  const removed: string[] = [];
  const sink: Sink = {
    aborted: 0,
    abort: () => {
      sink.aborted += 1;
      return Promise.resolve();
    },
  };
  const engines: ReelEngines<string, Sink> = {
    openSourceFrames: (req) => {
      calls.push(`source mask=${req.maskPath ?? 'none'}`);
      req.onWarning?.({ code: 'MASK_SHORT', message: 'mask is short' });
      return ok('source');
    },
    openReelEncoder: (req) => {
      calls.push(`encoder ${req.outPath}`);
      return Promise.resolve(ok(sink));
    },
    render: (req) => {
      calls.push(`render ${req.source}`);
      return Promise.resolve(ok(report('/out/take1.mp4')));
    },
    validateStyleSlots: () => Promise.resolve([]),
    brollSounds: () => Promise.resolve(ok([])),
    probeBroll: () => Promise.resolve(ok({})),
    musicPath: (trackId) => ok(`/assets/music/${trackId}.flac`),
    maskPath: () => '/work/an-1/person-mask.mkv',
    faceTrackPath: () => undefined,
    emojiPops: stubPops,
    exists: () => Promise.resolve(true),
    remove: (path) => {
      removed.push(path);
      return Promise.resolve();
    },
    ...over,
  };
  return { engines, sink, calls, removed };
}

export const request = {
  plan: examplePlan(),
  analysis: exampleAnalysis(),
  outPath: '/out/take1.mp4',
};
