import type { EditPlan, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  fileSummary,
  usableShots,
  footageVisuals,
  shotOf,
  swapCommand,
  type FootageFileView,
} from './footage-model.js';

const PATH = '/clips/trailer.mp4';

const file: FootageFileView = {
  file: 'trailer.mp4',
  path: PATH,
  durationMs: 20_000,
  shots: [
    { id: 'shot:trailer.mp4#0', path: PATH, startMs: 0, endMs: 4000, inMs: 1000 },
    { id: 'shot:trailer.mp4#6000', path: PATH, startMs: 6000, endMs: 9000, inMs: 6500 },
  ],
  dropped: { short: 2, black: 1, static: 0 },
};

const words = ['the', 'film', 'opened', 'today'].map(
  (text, i): TranscriptWord =>
    ({ text, range: { startMs: i * 500, endMs: i * 500 + 400 } }) as TranscriptWord,
);

const plan = {
  visuals: [
    {
      id: 'broll-2',
      template: 'video',
      anchor: { startWord: 2, endWord: 3 },
      layout: 'full-screen',
      data: { video: PATH, startMs: 1500, caption: 'x', crop: { top: 0.1, bottom: 0 } },
      theme: 'style-default',
    },
    {
      id: 'broll-0',
      template: 'video',
      anchor: { startWord: 0, endWord: 1 },
      layout: 'full-screen',
      data: { video: '/other.mp4', startMs: 0 },
      theme: 'style-default',
    },
    {
      id: 'kw',
      template: 'key-word',
      anchor: { startWord: 0, endWord: 0 },
      layout: 'lower-plate',
      data: {},
      theme: 'style-default',
    },
  ],
} as unknown as EditPlan;

function at<T>(list: readonly T[], k: number): T {
  const item = list[k];
  if (item === undefined) throw new Error(`no item ${String(k)}`);
  return item;
}

describe('footage model', () => {
  it('sums up a file', () => {
    expect(fileSummary(file)).toBe(
      'trailer.mp4: 2 shots (3 left out: short, black, still or covered)',
    );
    const soft = { ...file, shots: file.shots.map((s) => ({ ...s, soft: true })) };
    expect(fileSummary({ ...soft, dropped: { ...file.dropped, overlay: 1 } })).toBe(
      'trailer.mp4: 2 shots (4 left out: short, black, still or covered), 2 too soft to use',
    );
    expect(usableShots(soft)).toEqual([]);
    expect(fileSummary({ ...file, dropped: { short: 0, black: 0, static: 0 } })).toBe(
      'trailer.mp4: 2 shots',
    );
  });

  it('finds the plan’s visuals that play footage, with their length and words', () => {
    const visuals = footageVisuals(plan, words, [file]);
    expect(visuals).toEqual([
      {
        id: 'broll-2',
        startWord: 2,
        endWord: 3,
        path: PATH,
        startMs: 1500,
        lengthMs: 900,
        text: 'opened today',
      },
    ]);
    expect(shotOf(at(visuals, 0), [file])?.id).toBe('shot:trailer.mp4#0');
  });

  it('swaps a shot with one update_visual that keeps the other data', () => {
    const visual = at(footageVisuals(plan, words, [file]), 0);
    const command = swapCommand(plan, { visual, shot: at(file.shots, 1) });
    expect(command).toEqual({
      op: 'update_visual',
      id: 'broll-2',
      changes: { data: { video: PATH, startMs: 6500, caption: 'x' } },
    });
    expect(
      swapCommand({ visuals: [] } as unknown as EditPlan, {
        visual,
        shot: at(file.shots, 0),
      }),
    ).toBeUndefined();
  });

  it('brings the new shot’s crop, white ground and link along', () => {
    const visual = at(footageVisuals(plan, words, [file]), 0);
    const shot = {
      ...at(file.shots, 1),
      crop: { top: 0, bottom: 0.2 },
      onWhite: true,
      sourceUrl: 'https://example.org/t',
    };
    expect(swapCommand(plan, { visual, shot })?.changes).toEqual({
      data: {
        video: PATH,
        startMs: 6500,
        caption: 'x',
        crop: { top: 0, bottom: 0.2 },
        onWhite: true,
        sourceUrl: 'https://example.org/t',
      },
    });
  });
});
