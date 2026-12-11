import type { EditPlan, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { creditsPathFor, footageCredits } from './footage-credits.js';

const words = [0, 1, 2, 3].map((k) => ({
  text: `w${String(k)}`,
  range: { startMs: k * 1000, endMs: k * 1000 + 900 },
})) as unknown as TranscriptWord[];

const visual = (startWord: number, data: Record<string, unknown>, template = 'video') => ({
  id: `v${String(startWord)}`,
  template,
  anchor: { startWord, endWord: startWord + 1 },
  layout: 'full-screen',
  data,
});

const planOf = (visuals: unknown[]) => ({ visuals }) as unknown as EditPlan;

describe('footageCredits', () => {
  it('lists each clip in reel order: file, moment used and link', () => {
    const text = footageCredits(
      planOf([
        visual(2, { video: '/b/news.mp4', startMs: 4000 }),
        visual(0, { video: '/b/trailer.mp4', startMs: 1500, sourceUrl: 'https://example.org/t' }),
        visual(1, { query: 'not video' }, 'photo'),
      ]),
      words,
    );
    expect(text?.split('\n')).toEqual([
      'Footage used in this reel (source file → moment used → original URL)',
      '0.00 s (source clock): /b/trailer.mp4 at 1.50–3.40 s; https://example.org/t',
      '2.00 s (source clock): /b/news.mp4 at 4.00–5.90 s; original URL unknown',
      '',
    ]);
  });

  it('writes nothing for a plan without footage', () => {
    expect(footageCredits(planOf([]), words)).toBeUndefined();
  });

  it('sits beside the reel', () => {
    expect(creditsPathFor('/out/My take.mp4')).toBe('/out/My take credits.txt');
  });
});
