import { describe, expect, it } from 'vitest';
import type { BrollCandidate } from '../ports/broll-library.port.js';
import { matchCount, rankCandidates } from './broll-rank.js';

const pic = (id: string, title: string, tags?: string[]): BrollCandidate => ({
  id,
  source: 'openverse',
  title,
  licence: 'CC0 1.0',
  ...(tags === undefined ? {} : { tags }),
});

describe('rankCandidates', () => {
  it('puts pictures whose title or tags name the search words first, else keeps the order', () => {
    const office = pic('a', 'Audience members at the Drowsy Driving Forum', ['meeting', 'forum']);
    const cinema = pic('b', 'Theatre interior', ['cinema', 'seats', 'audience']);
    const lodge = pic('c', 'Lodge event', ['speech']);
    const ranked = rankCandidates([office, lodge, cinema], 'cinema audience seats');
    expect(ranked.map((r) => [r.candidate.id, r.matches])).toEqual([
      ['b', 3],
      ['a', 1],
      ['c', 0],
    ]);
  });

  it('matches plurals and ignores glue words', () => {
    expect(matchCount(pic('x', 'Old cinemas of Newcastle'), 'a cinema')).toBe(1);
    expect(matchCount(pic('x', 'The crowd'), 'the of a')).toBe(0);
  });
});
