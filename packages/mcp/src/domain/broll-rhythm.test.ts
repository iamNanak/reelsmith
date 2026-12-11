import { describe, expect, it } from 'vitest';
import { rhythmIssues, rhythmShares, type RhythmScene } from './broll-rhythm.js';
import { resolveCadence } from './director-cadence.js';

const cadence = resolveCadence('reel');
const words = [
  { text: 'hello', startMs: 3_000, endMs: 3_400 },
  { text: 'world', startMs: 3_500, endMs: 4_000 },
];

function codes(scenes: RhythmScene[], durationMs = 30_000) {
  return rhythmIssues({ scenes, durationMs, words, cadence }).map((i) => i.code);
}

const scene = (kind: RhythmScene['kind'], fromMs: number, toMs: number): RhythmScene => ({
  kind,
  fromMs,
  toMs,
  label: `${kind} ${String(fromMs)}`,
});

describe('rhythmIssues (ported from talking-head-b-roll --check)', () => {
  it('passes a plan that opens and closes on the speaker with good lengths', () => {
    expect(
      codes([
        scene('overlay', 4_000, 7_000),
        scene('cover', 10_000, 14_000),
        scene('overlay', 17_000, 20_000),
        scene('cover', 22_000, 26_000),
      ]),
    ).toEqual([]);
  });

  it('warns when the reel opens or closes on B-roll', () => {
    expect(codes([scene('cover', 500, 4_000)])).toContain('NOT_OPENING_ON_SPEAKER');
    expect(codes([scene('cover', 26_000, 30_000)])).toContain('NOT_CLOSING_ON_SPEAKER');
  });

  it('warns about long speaker stretches, short or long covers and covers back to back', () => {
    expect(codes([scene('overlay', 20_000, 22_000)])).toContain('SPEAKER_TOO_LONG');
    expect(codes([scene('cover', 5_000, 6_500)])).toContain('COVER_LENGTH');
    expect(codes([scene('cover', 5_000, 15_000)])).toContain('COVER_LENGTH');
    expect(codes([scene('cover', 5_000, 9_000), scene('cover', 9_000, 13_000)])).toContain(
      'COVERS_BACK_TO_BACK',
    );
  });

  it('warns about a sliver of speaker between scenes', () => {
    expect(codes([scene('overlay', 5_000, 8_000), scene('overlay', 8_400, 11_000)])).toContain(
      'SPEAKER_FLICKER',
    );
  });

  it('fails a scene that changes inside a word, or overlaps another', () => {
    const inside = { ...scene('overlay', 3_100, 6_000), speechFromMs: 3_200 };
    expect(codes([inside])).toContain('ANCHOR_INSIDE_WORD');
    expect(codes([scene('overlay', 5_000, 9_000), scene('overlay', 8_000, 12_000)])).toContain(
      'SCENES_OVERLAP',
    );
  });

  it('shares the reel between speaker, overlays and covers', () => {
    expect(rhythmShares([scene('split', 0, 2_000), scene('cover', 5_000, 9_000)], 10_000)).toEqual({
      speakerMs: 4_000,
      overlayMs: 2_000,
      coverMs: 4_000,
      stageMs: 0,
    });
  });

  it('counts stages apart, and lets documentary covers meet back to back', () => {
    const scenes = [
      scene('cover', 0, 2_000),
      scene('stage', 2_000, 4_000),
      scene('cover', 4_000, 6_000),
      scene('cover', 6_000, 8_000),
    ];
    expect(rhythmShares(scenes, 8_000)).toMatchObject({ speakerMs: 0, stageMs: 2_000 });
    const words: never[] = [];
    const doc = resolveCadence('documentary');
    const codes = (cadence: typeof doc) =>
      rhythmIssues({ scenes, durationMs: 8_000, words, cadence }).map((i) => i.code);
    expect(codes(doc)).not.toContain('COVERS_BACK_TO_BACK');
    expect(codes(resolveCadence('dense'))).toContain('COVERS_BACK_TO_BACK');
  });

  it('takes a documentary opening on a split, never a cover', () => {
    const codes = (kind: 'split' | 'cover') =>
      rhythmIssues({
        scenes: [scene(kind, 0, 2_000)],
        durationMs: 8_000,
        words: [],
        cadence: resolveCadence('documentary'),
      }).map((i) => i.code);
    expect(codes('split')).not.toContain('NOT_OPENING_ON_SPEAKER');
    expect(codes('cover')).toContain('NOT_OPENING_ON_SPEAKER');
  });
});
