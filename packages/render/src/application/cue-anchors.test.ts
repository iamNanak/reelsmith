import { canvasSize, engineError, err, ok, type Analysis, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fixtureAnalysis } from '../../test/render-harness.js';
import { sourceToFrameAt, type FramingInput } from '../domain/camera-view.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { HEAD_ROOM_SHARE } from '../domain/cue-placement.js';
import type { ScheduledCue } from '../domain/cue-schedule.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { CueAnchorRule } from '../domain/slot-baseline.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { anchorCues, type CueAnchorInput } from './cue-anchors.js';

const design = { width: 1080, height: 1920 };
const rule: CueAnchorRule = { slot: 'featured', overlapPx: 60, baselineY: 620, ascentPx: 210 };

function cue(id: string, fromMs: number, toMs: number) {
  const schedule = { id, slot: 'featured', visibleFromMs: fromMs, visibleToMs: toMs };
  return { key: `featured/${id}`, schedule: schedule as ScheduledCue, lottie: {} };
}

const track = (samples: unknown[]): FaceTrackSource => ({
  read: () => Promise.resolve(ok({ version: 1, samples })),
});
const box = (y: number, h = 0.2) => ({ x: 0.4, y, w: 0.2, h });

interface Overrides extends Partial<CueAnchorInput> {
  readonly canvas?: Canvas;
  readonly analysis?: Analysis;
  readonly crops?: FramingInput['crops'];
}

function input(overrides: Overrides): CueAnchorInput {
  const { canvas, analysis = fixtureAnalysis, crops, ...rest } = overrides;
  const layout = frameLayout(canvasSize(canvas ?? '9:16'), design);
  const { width, height } = analysis.media;
  const framing = { source: { width, height }, frame: layout.size };
  return {
    cues: [cue('a', 1000, 2000), cue('b', 3000, 4000)],
    rules: [rule],
    timeline: { durationMs: 9000, segments: [], words: [] },
    toFrame: sourceToFrameAt(crops === undefined ? framing : { ...framing, crops }),
    layout,
    look: captionLookFor(layout),
    captions: true,
    faceTracks: track([]),
    faceTrackPath: '/work/face-track.json',
    ...rest,
  };
}

/** No cuts: output time is source time. */
const uncut = {
  durationMs: 9000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 9000, outputStartMs: 0 }],
  words: [],
};

describe('anchorCues', () => {
  it('moves each placed cue so its baseline sits overlapPx below the head top', async () => {
    const faceTracks = track([
      { atMs: 1500, box: box(0.25) },
      { atMs: 3500, box: box(0.4) },
    ]);
    const anchors = await anchorCues(input({ faceTracks, timeline: uncut }));
    const headA = (0.25 - HEAD_ROOM_SHARE * 0.2) * 1920;
    const headB = (0.4 - HEAD_ROOM_SHARE * 0.2) * 1920;
    expect(anchors.shifts.get('featured/a')).toBe(Math.round(headA + 60 - 620));
    expect(anchors.shifts.get('featured/b')).toBe(Math.round(headB + 60 - 620));
    expect(anchors.issues).toEqual([]);
  });

  it('reads no face track and moves nothing when no slot asks for placement', async () => {
    const reads: string[] = [];
    const faceTracks: FaceTrackSource = {
      read: (path) => {
        reads.push(path);
        return Promise.resolve(ok({ version: 1, samples: [] }));
      },
    };
    const anchors = await anchorCues(input({ rules: [], faceTracks, timeline: uncut }));
    expect(anchors.shifts.size).toBe(0);
    expect(reads).toEqual([]);
  });

  it('keeps the template place with one warning when there is no face track', async () => {
    const faceTracks: FaceTrackSource = {
      read: () => Promise.resolve(err(engineError('FACE_TRACK_UNREADABLE', 'gone'))),
    };
    const anchors = await anchorCues(input({ faceTracks, timeline: uncut }));
    expect(anchors.shifts.size).toBe(0);
    expect(anchors.issues.map((issue) => [issue.severity, issue.code])).toEqual([
      ['warning', 'CUE_PLACEMENT_NO_FACE'],
    ]);
  });

  it('keeps the template place for a cue with no face seen while it shows', async () => {
    const faceTracks = track([{ atMs: 1500, box: box(0.2) }, { atMs: 3500 }]);
    const anchors = await anchorCues(input({ faceTracks, timeline: uncut }));
    expect(anchors.shifts.has('featured/a')).toBe(true);
    expect(anchors.shifts.has('featured/b')).toBe(false);
  });

  it('keeps a low head clear of the caption block', async () => {
    const faceTracks = track([{ atMs: 1500, box: box(0.75) }]);
    const base = input({ faceTracks, timeline: uncut });
    const anchors = await anchorCues(base);
    const block = base.look.bottomY - 2 * Math.round(base.look.fontPx * base.look.lineHeight);
    expect(620 + (anchors.shifts.get('featured/a') ?? 0)).toBe(block - base.look.padPx);
  });

  it('maps the face through the cover fit and design scale on 16:9', async () => {
    // A 1920×1080 source on the 1920×1080 canvas: rows map 1:1 onto the frame.
    const analysis: Analysis = {
      ...fixtureAnalysis,
      media: { ...fixtureAnalysis.media, width: 1920, height: 1080 },
    };
    const faceTracks = track([{ atMs: 1500, box: box(0.4, 0.3) }]);
    const base = input({ canvas: '16:9', analysis, faceTracks, timeline: uncut });
    const anchors = await anchorCues(base);
    const { designScale, designDest } = base.layout;
    const head = (0.4 - HEAD_ROOM_SHARE * 0.3) * 1080;
    const templateBaseline = designDest.y + 620 * designScale;
    const expected = Math.round(head + 60 * designScale - templateBaseline);
    expect(anchors.shifts.get('featured/a')).toBe(expected);
  });

  it("places the cue from the head on encode's reframe crop when it moved", async () => {
    // A 3:4 clip on 16:9 is scaled ×4 to 1920×2560. The crop cuts from row 300 instead of the
    // centre 740, so the head sits 440 px lower on the frame than the centre crop puts it.
    const analysis: Analysis = {
      ...fixtureAnalysis,
      media: { ...fixtureAnalysis.media, width: 480, height: 640 },
    };
    const faceTracks = track([{ atMs: 1500, box: box(0.45, 0.2) }]);
    const list = Array.from({ length: 300 }, () => ({ x: 0, y: 300, width: 1920, height: 2560 }));
    const crops = { list, rate: { num: 30, den: 1 }, toOutputMs: (ms: number) => ms };
    const base = { canvas: '16:9' as const, analysis, faceTracks, timeline: uncut };
    const centred = await anchorCues(input(base));
    const reframed = await anchorCues(input({ ...base, crops }));
    const { designScale, designDest } = input(base).layout;
    const head = (0.45 - HEAD_ROOM_SHARE * 0.2) * 2560 - 300;
    const expected = Math.round(head + 60 * designScale - (designDest.y + 620 * designScale));
    expect(reframed.shifts.get('featured/a')).toBe(expected);
    expect(centred.shifts.get('featured/a')).toBe(expected - 440);
  });
});
