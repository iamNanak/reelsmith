import { engineError, err, ok, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fixtureAnalysis } from '../../test/render-harness.js';
import { sourceToFrameAt } from '../domain/camera-view.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { placeSpeakers } from './speaker-setup.js';
import type { ScheduledVisual } from './visual-setup.js';

function scheduled(layout: Visual['layout']): ScheduledVisual {
  const visual: Visual = {
    id: layout,
    template: 'steps-list',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: {},
    theme: 'style-default',
  };
  const word = {
    i: 0,
    text: 'hi',
    emphasis: false,
    source: { startMs: 2000, endMs: 2300 },
    output: { startMs: 2000, endMs: 2300 },
  };
  return { visual, theme: defaultTheme(), window: word.output, words: [word] };
}

const track = (samples: unknown[]): FaceTrackSource => ({
  read: () => Promise.resolve(ok({ version: 1, samples })),
});
const frame = { width: 1080, height: 1920 };
const { width, height } = fixtureAnalysis.media;
const toFrame = sourceToFrameAt({ source: { width, height }, frame });
const box = { x: 0.4, y: 0.2, w: 0.2, h: 0.1 };

describe('placeSpeakers', () => {
  it('gives behind-speaker and lower-plate visuals the speaker seen around their words only', async () => {
    const faceTracks = track([
      { atMs: 2100, box },
      { atMs: 9000, box: { ...box, x: 0 } },
    ]);
    const visuals = ['behind-speaker', 'lower-plate', 'full-screen'] as const;
    const input = {
      visuals: visuals.map(scheduled),
      toFrame,
      frame,
      faceTracks,
      faceTrackPath: 'f',
    };
    const placed = await placeSpeakers(input);
    expect(placed.issues).toEqual([]);
    for (const item of placed.visuals.slice(0, 2)) {
      expect(item.speakerBoxes).toHaveLength(2);
      expect(item.faceBox).toEqual(item.speakerBoxes?.[0]);
      expect(item.splitAim?.x).toBeCloseTo(0.5, 2);
    }
    expect(placed.visuals[2]?.speakerBoxes).toBeUndefined();
  });

  it('gives top-card and face-circle visuals the face too', async () => {
    const faceTracks = track([{ atMs: 2100, box }]);
    const visuals = ['top-card', 'face-circle'] as const;
    const input = {
      visuals: visuals.map(scheduled),
      toFrame,
      frame,
      faceTracks,
      faceTrackPath: 'f',
    };
    const placed = await placeSpeakers(input);
    for (const item of placed.visuals) {
      expect(item.faceBox).toBeDefined();
      expect(item.splitAim).toBeDefined();
    }
  });

  it('warns about no face track only when a behind-speaker visual needs one', async () => {
    const faceTracks: FaceTrackSource = {
      read: () => Promise.resolve(err(engineError('FACE_TRACK_UNREADABLE', 'gone'))),
    };
    const visuals = [scheduled('lower-plate')];
    const placed = await placeSpeakers({ visuals, toFrame, frame, faceTracks });
    expect(placed).toEqual({ visuals, issues: [] });
  });

  it('warns and keeps the usual place without a usable face track', async () => {
    const faceTracks: FaceTrackSource = {
      read: () => Promise.resolve(err(engineError('FACE_TRACK_UNREADABLE', 'gone'))),
    };
    const visuals = [scheduled('behind-speaker')];
    const input = { visuals, toFrame, frame, faceTracks };
    const placed = await placeSpeakers(input);
    expect(placed.visuals).toEqual(visuals);
    expect(placed.issues.map((issue) => issue.code)).toEqual(['VISUAL_SPEAKER_UNKNOWN']);
    const none = await placeSpeakers({ ...input, visuals: [scheduled('full-screen')] });
    expect(none.issues).toEqual([]);
  });
});
