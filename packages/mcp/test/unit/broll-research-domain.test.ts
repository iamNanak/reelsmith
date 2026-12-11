import { describe, expect, it } from 'vitest';
import {
  candidateCoverage,
  checkCandidate,
  sourceKeyOf,
  type CandidateInput,
} from '../../src/domain/broll-candidates.js';
import type { Candidate, ResearchBeat } from '../../src/domain/broll-research.js';
import { researchBeats } from '../../src/domain/broll-research-beats.js';
import { searchTasks } from '../../src/domain/broll-research-tasks.js';
import { timedWords } from '../clip-words.js';

const SCRIPT =
  'A 100 minute film just opened across China. | Not one actor was on set. | It is called San Xing Dui, a feature from Bonafilm Group. | ' +
  'The new preview leans on up to 15 image references. | Consistency is still the fight.';

const beats = researchBeats(timedWords(SCRIPT));

describe('researchBeats', () => {
  it('marks the first 5 s as hook beats and the rest as claims or context', () => {
    expect(beats.map((b) => b.role)).toEqual(['hook', 'hook', 'claim', 'claim', 'context']);
  });

  it('names the thing, the verb and every number with the words after it', () => {
    const [first, , named, numbered] = beats;
    expect(first?.mustShow.verb).toBe('opened');
    expect(first?.mustShow.numbers.map((n) => n.text)).toEqual(['100 minute film']);
    expect(named?.mustShow.thing).toMatch(/San Xing Dui|Bonafilm Group/u);
    expect(numbered?.mustShow.numbers[0]?.text).toBe('15 image references');
    expect(numbered?.mustShow.verb).toBe('leans');
  });

  it('drops possessives from names and never counts a label like Q4 as a number', () => {
    const [b] = researchBeats(timedWords("Then Vidu's new Q4 preview shipped."));
    expect(b?.mustShow).toMatchObject({ thing: 'Vidu', named: true, numbers: [] });
  });
});

describe('searchTasks', () => {
  const tasks = searchTasks({
    beats,
    topic: 'AI-generated feature film',
    subjects: ['San Xing Dui'],
    day: '2026-12-11',
  });

  it('runs X for this week first, then official, creators and receipts', () => {
    const tiers = tasks.map((t) => t.tier);
    expect(tiers[0]).toBe('trending');
    expect(tasks[0]?.platform).toBe('x');
    expect(tasks[0]?.query).toContain('since:2026-12-04');
    const order = ['trending', 'official', 'creators', 'receipts'];
    expect([...tiers].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(tiers);
    expect(tasks.map((t) => t.id)).toEqual(tasks.map((_, k) => `s${String(k + 1)}`));
  });

  it('asks for a source for each spoken number and the trending hook clip', () => {
    const receipt = tasks.find((t) => t.tier === 'receipts' && t.query.includes('15 image'));
    expect(receipt?.lookFor).toContain('first-hand source');
    expect(tasks[0]?.beats).toEqual(['r1', 'r2']);
  });
});

const beat = (role: ResearchBeat['role'], id = 'r1'): ResearchBeat => ({
  id,
  startWord: 0,
  endWord: 3,
  startMs: 0,
  endMs: 1000,
  text: 'x',
  role,
  mustShow: { thing: 'DLSS 5', named: true, verb: 'renders', numbers: [] },
});

const input = (over: Partial<CandidateInput> = {}): CandidateInput => ({
  beat: 'r1',
  platform: 'youtube',
  source: 'https://www.youtube.com/watch?v=abcdefghijk',
  creator: '@maker',
  title: 'Official reveal',
  proves: 'shows it on',
  showsClaim: true,
  publishedAt: '2026-12-08',
  ...over,
});

describe('checkCandidate', () => {
  const day = '2026-12-11';

  it('keys one video the same under every URL form', () => {
    expect(sourceKeyOf('https://youtu.be/abcdefghijk?t=3')).toBe('youtube:abcdefghijk');
    expect(sourceKeyOf('https://x.com/a/status/123456789')).toBe('x:123456789');
    expect(sourceKeyOf('https://twitter.com/b/status/123456789/video/1')).toBe('x:123456789');
  });

  it('lets footage that does not show the effect only set the scene', () => {
    const c = checkCandidate({
      input: input({ showsClaim: false }),
      beat: beat('claim'),
      before: [],
      day,
    });
    expect(c.use).toBe('scene-only');
    expect(c.notes[0]).toContain('never carry the claim');
  });

  it('flags old footage, old hook clips and missing dates', () => {
    const old = checkCandidate({
      input: input({ publishedAt: '2026-05-01' }),
      beat: beat('hook'),
      before: [],
      day,
    });
    expect(old.flags).toEqual(['stale', 'hook-not-trending']);
    const undated = checkCandidate({
      input: input({ publishedAt: undefined }),
      beat: beat('hook'),
      before: [],
      day,
    });
    expect(undated.flags).toEqual(['date-unknown']);
  });

  it('flags the same video or character on another beat', () => {
    const first = checkCandidate({
      input: input({ characters: ['Cpl. Dunn'] }),
      beat: beat('claim'),
      before: [],
      day,
    });
    const again = checkCandidate({
      input: input({
        beat: 'r2',
        source: 'https://youtu.be/abcdefghijk',
        characters: ['cpl. dunn'],
      }),
      beat: beat('claim', 'r2'),
      before: [first],
      day,
    });
    expect(again.id).toBe('c2');
    expect(again.flags).toEqual(['reused-source', 'same-character']);
  });

  it('counts distinct clips and claim beats still without proof', () => {
    const b = [beat('hook'), beat('claim', 'r2')];
    const c: Candidate = checkCandidate({ input: input(), beat: beat('hook'), before: [], day });
    expect(candidateCoverage(b, [c])).toEqual({
      distinct: 1,
      goal: 12,
      claimBeatsWithout: ['r2'],
      hookReady: true,
    });
  });
});
