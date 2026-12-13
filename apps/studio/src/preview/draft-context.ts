// What the draft controller works from: the page's visibility, and the current ask (the plan as
// drafted, its cuts, its frame length), worked out from the Studio state.
import type { TimelineSegment } from '@reelsmith/schema';
import { timelineOf } from '../plan-model.js';
import { withoutDefaults } from '../render-options.js';
import type { Player } from '../player/player.js';
import { sourceToOutput } from '../player/time-map.js';
import type { Store, StudioState } from '../store.js';
import { windowOf } from './draft-grid.js';
import type { PipelineAsk } from './draft-pipeline.js';

export interface PageVisibility {
  hidden(): boolean;
  /** Returns the unsubscribe. */
  onChange(listener: () => void): () => void;
}

export function documentPage(): PageVisibility {
  return {
    hidden: () => document.hidden,
    onChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => {
        document.removeEventListener('visibilitychange', listener);
      };
    },
  };
}

/** What the controller asks for now: the plan as drafted, and its cuts. */
export interface Current {
  readonly ask: PipelineAsk;
  readonly segments: readonly TimelineSegment[];
  readonly frameMs: number;
}

export const firstError = (s: StudioState) => s.issues.find((i) => i.severity === 'error')?.message;

function currentOf(s: StudioState): Current | undefined {
  const timeline = timelineOf(s.plan, s.analysis);
  if (s.planId === undefined || timeline === undefined || timeline.durationMs <= 0)
    return undefined;
  const fps = s.analysis?.media.fps ?? 30;
  const frameMs = 1000 / (fps > 0 ? fps : 30);
  const ask: PipelineAsk = {
    planId: s.planId,
    canvas: s.previewCanvas,
    options: withoutDefaults(s.renderOptions),
    durationMs: timeline.durationMs,
    frameMs,
  };
  return { ask, segments: timeline.segments, frameMs };
}

/** The current ask (worked out again only when the plan, analysis or options change) and the playhead. */
export class CurrentAsk {
  private memo: { key: readonly unknown[]; at: Current | undefined } | undefined;

  constructor(
    private readonly store: Store,
    private readonly player: Player,
  ) {}

  get(): Current | undefined {
    const s = this.store.get();
    const key = [s.plan, s.analysis, s.planId, s.previewCanvas, s.renderOptions];
    const memo = this.memo;
    if (memo === undefined || key.some((value, i) => value !== memo.key[i])) {
      this.memo = { key, at: currentOf(s) };
    }
    return this.memo?.at;
  }

  /** The playhead on the reel's (output) clock, whatever the player shows now. */
  outputMs(current: Current): number {
    return sourceToOutput(current.segments, this.player.sourceMs());
  }

  /** The playhead's window; the very end (and a short tail) counts as the last window. */
  playheadWindow(current: Current): number {
    const { durationMs } = current.ask;
    return windowOf(Math.min(this.outputMs(current), durationMs - 1), current.ask);
  }
}
