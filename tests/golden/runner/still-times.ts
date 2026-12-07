// Where to take before/after stills: the first style cue, and two captions spread over the reel.
import type { RenderReport } from '@reelsmith/schema';

export interface StillTime {
  readonly name: string;
  readonly atMs: number;
}

const middle = (span: { startMs: number; endMs: number }): number =>
  Math.round((span.startMs + span.endMs) / 2);

export function stillTimes(report: Pick<RenderReport, 'cueEvents' | 'captionEvents'>): StillTime[] {
  const cue = report.cueEvents[0];
  const captions = report.captionEvents;
  const picks = [1, 2].flatMap((third) => {
    const event = captions[Math.floor((captions.length * third) / 3)];
    return event === undefined ? [] : [{ name: `caption-${String(third)}`, atMs: middle(event) }];
  });
  return [...(cue === undefined ? [] : [{ name: 'cue', atMs: middle(cue) }]), ...picks];
}
