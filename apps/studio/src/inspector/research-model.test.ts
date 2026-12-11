import { describe, expect, it, vi } from 'vitest';
import {
  candidateArgs,
  emptyDraft,
  platformOf,
  percentDone,
  windowArgs,
  cleanEyes,
} from './research-forms.js';
import {
  count,
  coverage,
  flagWords,
  footageOf,
  itemWords,
  mustShowLines,
  searchUrl,
  sizeText,
  stillsOf,
  tasksInOrder,
  totalSize,
  type RBeat,
  type RCandidate,
  type RItem,
  type RRecord,
  type RTask,
} from './research-model.js';

const beat = (id: string, role: RBeat['role'], thing = ''): RBeat => ({
  id,
  role,
  startWord: 0,
  endWord: 1,
  startMs: 0,
  endMs: 1000,
  text: 'x',
  mustShow: { thing, verb: '', numbers: [] },
});

const cand = (over: Partial<RCandidate>): RCandidate => ({
  id: 'c1',
  beat: 'r1',
  platform: 'x',
  source: 'https://x.com/a/status/1',
  sourceKey: 'x:1',
  creator: '@a',
  title: 't',
  proves: 'shows it',
  use: 'claim',
  flags: [],
  notes: [],
  ...over,
});

const record = (over: Partial<RRecord>): RRecord => ({
  id: 'rr-1',
  analysisId: 'an-1',
  topic: 't',
  subjects: [],
  day: '2026-12-11',
  beats: [beat('r1', 'hook'), beat('r2', 'claim'), beat('r3', 'context')],
  tasks: [],
  candidates: [],
  windows: [],
  downloads: [],
  ...over,
});

describe('research model', () => {
  it('keeps the method’s search order', () => {
    const task = (id: string, tier: RTask['tier']): RTask => ({
      id,
      tier,
      platform: 'x',
      query: id,
      beats: [],
      lookFor: '',
    });
    const order = tasksInOrder([
      task('a', 'receipts'),
      task('b', 'official'),
      task('c', 'trending'),
      task('d', 'creators'),
      task('e', 'official'),
    ]).map((t) => t.id);
    expect(order).toEqual(['c', 'b', 'e', 'd', 'a']);
  });

  it('opens searches on the site itself, query encoded', () => {
    expect(searchUrl({ platform: 'x', query: '"Vidu" filter:videos' })).toBe(
      'https://x.com/search?q=%22Vidu%22%20filter%3Avideos&f=live',
    );
    expect(searchUrl({ platform: 'youtube', query: 'a b' })).toBe(
      'https://www.youtube.com/results?search_query=a%20b',
    );
    expect(searchUrl({ platform: 'news', query: 'a' })).toContain('news.google.com');
    expect(searchUrl({ platform: 'reddit', query: 'a' })).toContain('reddit.com/search');
    expect(searchUrl({ platform: 'web', query: 'a' })).toContain('google.com/search');
  });

  it('says what must be on screen, or only the scene', () => {
    const b: RBeat = {
      ...beat('r1', 'claim', 'Vidu'),
      mustShow: { thing: 'Vidu', verb: 'renders', numbers: [{ text: '40%' }] },
    };
    expect(mustShowLines(b)).toEqual([
      'The thing itself: Vidu',
      'Being done: renders',
      'The number 40%, with its source',
    ]);
    expect(mustShowLines(beat('r3', 'context'))).toEqual(['Only the scene']);
  });

  it('puts scene-only first and words every flag', () => {
    const words = flagWords(cand({ use: 'scene-only', flags: ['stale', 'reused-source', 'new'] }));
    expect(words).toEqual([
      'Scene only: does not show the claim',
      'Old: over 90 days',
      'Same video as another beat',
      'new',
    ]);
  });

  it('counts distinct videos and whether the hook is real and recent', () => {
    const r = record({
      candidates: [
        cand({ id: 'c1', beat: 'r1', flags: ['date-unknown'] }),
        cand({ id: 'c2', beat: 'r2', sourceKey: 'x:1' }),
        cand({ id: 'c3', beat: 'r3', sourceKey: 'youtube:a', use: 'scene-only' }),
      ],
    });
    expect(coverage(r)).toEqual({
      distinct: 2,
      goal: 12,
      hookReady: false,
      claimBeatsWithout: [],
    });
    const ready = record({ candidates: [cand({ beat: 'r1' })] });
    expect(coverage(ready)).toMatchObject({ hookReady: true, claimBeatsWithout: ['r2'] });
  });

  it('picks moments on the user’s file or a downloaded proxy', () => {
    const file = cand({ id: 'c1', platform: 'file', source: '/b/a.mp4' });
    const url = cand({ id: 'c2' });
    const r = record({
      downloads: [{ fileName: 'c2.mp4', candidate: 'c2', kind: 'proxy', path: '/w/c2.mp4' }],
    });
    expect(footageOf(r, file)).toBe('/b/a.mp4');
    expect(footageOf(r, url)).toBe('/w/c2.mp4');
    expect(footageOf(record({}), url)).toBeUndefined();
  });

  it('finds each window’s stills by its label', () => {
    const images = [
      { src: 'a', label: 'w1 first (0 ms in the file)' },
      { src: 'b', label: 'w10 first (0 ms in the file)' },
      { src: 'c', label: 'w1 last (900 ms in the file)' },
    ];
    expect(stillsOf(images, 'w1').map((i) => i.src)).toEqual(['a', 'c']);
  });

  it('words sizes and list items', () => {
    expect([count(1, 'file'), count(2, 'file')]).toEqual(['1 file', '2 files']);
    expect(sizeText(undefined)).toBe('size unknown');
    expect(sizeText(12_400_000)).toBe('12 MB');
    expect(sizeText(2_500_000_000)).toBe('2.5 GB');
    const items: RItem[] = [
      { fileName: 'a', candidate: 'c1', source: 's', kind: 'proxy', estimatedBytes: 5e6 },
      {
        fileName: 'b',
        candidate: 'c2',
        source: 's',
        kind: 'section',
        fromSec: 1,
        toSec: 4.5,
      },
    ];
    expect(totalSize(items)).toBe('5 MB or more');
    const [proxy, section] = items as [RItem, RItem];
    expect(itemWords(section)).toBe('Section 1.0–4.5 s');
    expect(itemWords({ ...proxy, kind: 'on-disk' })).toBe('Already on this computer');
  });
});

describe('research forms', () => {
  const filled = {
    ...emptyDraft(),
    url: 'https://x.com/a/status/1',
    creator: ' @a ',
    title: 'Clip',
    proves: 'shows it run',
    characters: 'Neo, , Trinity',
  };

  it('builds a candidate from a link, leaving a missing date out', () => {
    expect(candidateArgs('r1', filled)).toEqual({
      ok: true,
      value: {
        beat: 'r1',
        platform: 'x',
        source: 'https://x.com/a/status/1',
        creator: '@a',
        title: 'Clip',
        proves: 'shows it run',
        showsClaim: false,
        characters: ['Neo', 'Trinity'],
      },
    });
  });

  it('prefers a B-roll folder file over the link', () => {
    const built = candidateArgs('r1', {
      ...filled,
      file: 'folder:a.mp4',
      publishedAt: '2026-12-01',
    });
    expect(built).toMatchObject({
      ok: true,
      value: { platform: 'file', source: 'folder:a.mp4', publishedAt: '2026-12-01' },
    });
  });

  it('says what is missing in plain words', () => {
    expect(candidateArgs('r1', emptyDraft())).toMatchObject({ ok: false });
    expect(candidateArgs('r1', { ...filled, creator: '' })).toEqual({
      ok: false,
      reason: 'Add who posted it (a handle or channel).',
    });
    expect(candidateArgs('r1', { ...filled, publishedAt: '1/12/2026' })).toMatchObject({
      ok: false,
    });
  });

  it('knows platforms by host', () => {
    expect(platformOf('https://twitter.com/a')).toBe('x');
    expect(platformOf('https://m.youtube.com/watch?v=1')).toBe('youtube');
    expect(platformOf('https://youtu.be/abc')).toBe('youtube');
    expect(platformOf('https://old.reddit.com/r/a')).toBe('reddit');
    expect(platformOf('https://example.com')).toBe('web');
  });

  it('builds a window, with eyes only when given', () => {
    const at = { candidate: 'c1', beat: 'r1' };
    expect(windowArgs(at, { inSec: '1.5', outSec: '4' })).toEqual({
      ok: true,
      value: { candidate: 'c1', beat: 'r1', inSec: 1.5, outSec: 4 },
    });
    const eyes = cleanEyes();
    expect(windowArgs(at, { inSec: '0', outSec: '2' }, eyes)).toMatchObject({ value: { eyes } });
    expect(windowArgs(at, { inSec: '', outSec: '2' })).toMatchObject({ ok: false });
    expect(windowArgs(at, { inSec: '3', outSec: '2' })).toEqual({
      ok: false,
      reason: 'The end must come after the start.',
    });
  });

  it('measures download progress', () => {
    expect(percentDone(4, 1)).toBe(25);
    expect(percentDone(0, 0)).toBe(100);
    expect(percentDone(2, 5)).toBe(100);
  });
});

describe('remembered research', () => {
  it('keeps the last research per clip, and copes without storage', async () => {
    const { rememberId, rememberedId } = await import('./research-memory.js');
    expect(rememberedId('an-1')).toBeUndefined();
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
    });
    rememberId('an-1', 'rr-1');
    rememberId('an-1', 42);
    expect(rememberedId('an-1')).toBe('rr-1');
    expect(rememberedId('an-2')).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
