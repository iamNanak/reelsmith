// What the draft controller works from: the page's visibility, and the current ask (the plan as
// drafted, its cuts, its frame length), worked out from the Studio state.
import type { TimelineSegment } from '@reelsmith/schema';
import { timelineOf } from '../plan-model.js';
import { withoutDefaults } from '../render-options.js';
import type { StudioState } from '../store.js';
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

export /** What the controller asks for now: the plan as drafted, and its cuts. */
interface Current {
  readonly ask: PipelineAsk;
  readonly segments: readonly TimelineSegment[];
  readonly frameMs: number;
}

export const firstError = (s: StudioState) => s.issues.find((i) => i.severity === 'error')?.message;

export function currentOf(s: StudioState): Current | undefined {
  const timeline = timelineOf(s.plan, s.analysis);
  if (s.planId === undefined || timeline === undefined || timeline.durationMs <= 0)
    return undefined;
  const ask: PipelineAsk = {
    planId: s.planId,
    canvas: s.previewCanvas,
    options: withoutDefaults(s.renderOptions),
    durationMs: timeline.durationMs,
  };
  const fps = s.analysis?.media.fps ?? 30;
  return { ask, segments: timeline.segments, frameMs: 1000 / (fps > 0 ? fps : 30) };
}
