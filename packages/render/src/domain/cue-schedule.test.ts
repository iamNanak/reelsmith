import { RenderReportSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { cueAt, cueEvents, scheduleCues } from './cue-schedule.js';
import type { CueMarkers } from './lottie-markers.js';

const MARKERS: CueMarkers = {
  fps: 30,
  in: { startFrame: 0, durationFrames: 12 }, // 400 ms
  hold: { startFrame: 12, durationFrames: 0 },
  out: { startFrame: 60, durationFrames: 15 }, // 500 ms
};

function request(id: string, startMs: number, endMs: number) {
  return { id, slot: 'featured', anchor: { startMs, endMs } };
}

describe('scheduleCues', () => {
  it('orders cues by when their words are spoken', () => {
    const schedule = scheduleCues([request('b', 5000, 5400), request('a', 1000, 1300)], {
      markers: MARKERS,
      durationMs: 9000,
    });
    expect(schedule.map((cue) => cue.id)).toEqual(['a', 'b']);
    expect(schedule[0]).toMatchObject({ visibleFromMs: 600, visibleToMs: 1800 });
  });

  it("cuts a cue short when the next cue's entrance starts", () => {
    const schedule = scheduleCues([request('a', 1000, 1300), request('b', 1900, 2200)], {
      markers: MARKERS,
      durationMs: 9000,
    });
    // a would exit until 1800; b's entrance starts at 1500.
    expect(schedule[0]?.visibleToMs).toBe(1500);
    expect(cueAt(schedule, 1499)?.cue.id).toBe('a');
    expect(cueAt(schedule, 1500)?.cue.id).toBe('b');
  });

  it('clips the last cue to the end of the video', () => {
    const schedule = scheduleCues([request('a', 8700, 8900)], {
      markers: MARKERS,
      durationMs: 9000,
    });
    expect(schedule[0]?.visibleToMs).toBe(9000);
  });

  it('shows an opening cue (hook) settled from 0 ms, then its exit', () => {
    const hook = { ...request('hook', 0, 3000), slot: 'hook', opening: true };
    const [cue] = scheduleCues([hook], { markers: MARKERS, durationMs: 9000 });
    expect(cue).toMatchObject({ visibleFromMs: 0, visibleToMs: 3500 });
    expect(cue === undefined ? undefined : cueAt([cue], 0)?.frame).toBe(12);
  });

  it('ends an opening cue with a reel shorter than the hook (edge case 16)', () => {
    const hook = { ...request('hook', 0, 1200), slot: 'hook', opening: true };
    const [cue] = scheduleCues([hook], { markers: MARKERS, durationMs: 1200 });
    expect(cue).toMatchObject({ visibleFromMs: 0, visibleToMs: 1200 });
    expect(cueEvents(cue === undefined ? [] : [cue])).toEqual([
      { slot: 'hook', id: 'hook', startMs: 0, endMs: 1200 },
    ]);
  });
});

describe('cueAt', () => {
  const schedule = scheduleCues([request('a', 1000, 1300)], { markers: MARKERS, durationMs: 9000 });

  it('returns the cue and the Lottie frame to draw', () => {
    expect(cueAt(schedule, 1000)).toEqual({ cue: schedule[0], frame: 12 });
  });

  it('returns nothing when no cue is on screen', () => {
    expect(cueAt(schedule, 500)).toBeUndefined();
    expect(cueAt(schedule, 1800)).toBeUndefined();
  });
});

describe('cueEvents', () => {
  it('reports when each cue was on screen in whole ms, matching the RenderReport schema', () => {
    const schedule = scheduleCues([request('a', 1000, 1300)], {
      markers: MARKERS,
      durationMs: 9000,
    });
    const events = cueEvents(schedule);
    expect(events).toEqual([{ slot: 'featured', id: 'a', startMs: 600, endMs: 1800 }]);
    const report = {
      version: 1,
      outputPath: '/tmp/out.mp4',
      durationMs: 9000,
      frameRate: { num: 30, den: 1 },
      frames: 270,
      captionEvents: [],
      cueEvents: events,
      stageMs: {},
      issues: [],
    };
    expect(RenderReportSchema.safeParse(report).success).toBe(true);
  });
});
