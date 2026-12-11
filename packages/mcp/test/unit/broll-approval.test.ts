import { describe, expect, it } from 'vitest';
import {
  approvalLine,
  estimateBytes,
  proxyItems,
  sectionItems,
  totalBytes,
} from '../../src/domain/broll-approval.js';
import { creditsText } from '../../src/domain/broll-credits.js';
import { placeWindows } from '../../src/domain/broll-placement.js';
import type {
  BrollWindow,
  Candidate,
  ResearchBeat,
  ResearchRecord,
} from '../../src/domain/broll-research.js';

const cand = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  beat: 'r1',
  platform: 'youtube',
  source: `https://youtu.be/${id.padEnd(11, 'x')}`,
  sourceKey: `youtube:${id}`,
  creator: `@maker${id}`,
  title: 'Official Reveal: Part 1!',
  proves: 'shows it',
  showsClaim: true,
  durationSec: 120,
  characters: [],
  use: 'claim',
  flags: [],
  notes: [],
  ...over,
});

const win = (id: string, over: Partial<BrollWindow> = {}): BrollWindow => ({
  id,
  candidate: 'c1',
  beat: 'r1',
  inSec: 10,
  outSec: 11.5,
  region: { x0: 0, x1: 1, y0: 0, y1: 1 },
  cx: 0.5,
  size: [1080, 810],
  scale: 0.75,
  verdict: 'pass',
  problems: [],
  notes: [],
  ...over,
});

const beat = (id: string, words: [number, number], role: ResearchBeat['role']) => ({
  id,
  startWord: words[0],
  endWord: words[1],
  startMs: words[0] * 400,
  endMs: words[1] * 400 + 300,
  text: 'words',
  role,
  mustShow: { thing: 'it', named: false, verb: '', numbers: [] },
});

describe('approval lists', () => {
  it('lists whole 360p proxies, local files as on disk', () => {
    const items = proxyItems([cand('c1'), cand('c2', { platform: 'file', source: '/b/clip.mp4' })]);
    expect(items[0]).toMatchObject({
      fileName: 'c1-official-reveal-part-1-proxy',
      kind: 'proxy',
      height: 360,
    });
    expect(items[0]?.estimatedBytes).toBe(estimateBytes(120, 360));
    expect(items[1]).toMatchObject({ kind: 'on-disk', estimatedBytes: 0 });
    expect(items[1] && approvalLine(items[1])).toContain('on disk, nothing to download');
  });

  it('asks only for the passed seconds, padded and joined per video', () => {
    const windows = [
      win('w1'),
      win('w2', { inSec: 12.5, outSec: 13 }),
      win('w3', { inSec: 40, outSec: 41 }),
      win('w4', { inSec: 60, outSec: 61, verdict: 'reject' }),
    ];
    const items = sectionItems({ candidates: [cand('c1')], windows, height: 2160 });
    expect(items.map((i) => [i.fromSec, i.toSec])).toEqual([
      [9.5, 13.5],
      [39.5, 41.5],
    ]);
    expect(items[0]?.fileName).toBe('c1-official-reveal-part-1_9.5-13.5');
    expect(totalBytes(items)).toBe(estimateBytes(4, 2160) + estimateBytes(2, 2160));
    expect(items[0] && approvalLine(items[0])).toBe(
      'c1-official-reveal-part-1_9.5-13.5 ← https://youtu.be/c1xxxxxxxxx (2160p 9.5–13.5 s, ~10.0 MB)',
    );
  });

  it('says the size is unknown when a length is missing', () => {
    const undated: Candidate = { ...cand('c1') };
    delete (undated as { durationSec?: number }).durationSec;
    expect(totalBytes(proxyItems([undated]))).toBeUndefined();
  });
});

const record = (over: Partial<ResearchRecord> = {}): ResearchRecord => ({
  version: 1,
  id: 'rr-000000000000',
  analysisId: 'an-1',
  topic: 'AI film',
  subjects: [],
  day: '2026-12-11',
  beats: [beat('r1', [0, 5], 'hook'), beat('r2', [6, 11], 'claim')],
  tasks: [],
  candidates: [cand('c1'), cand('c2', { platform: 'file', source: '/b/own.mp4', creator: 'you' })],
  windows: [
    win('w1'),
    win('w2', { inSec: 30, outSec: 31 }),
    win('w3', { candidate: 'c2', beat: 'r2', inSec: 3, outSec: 4, size: [1080, 1920] }),
  ],
  downloads: [
    {
      fileName: 'c1_9.5-11.5',
      candidate: 'c1',
      kind: 'section',
      path: '/w/a.webm',
      fromSec: 9.5,
      toSec: 12,
    },
    { fileName: '/b/own.mp4', candidate: 'c2', kind: 'on-disk', path: '/b/own.mp4' },
  ],
  ...over,
});

describe('placeWindows', () => {
  it('plays each window from its moment in the downloaded section, on its share of the words', () => {
    const p = placeWindows(record());
    expect(p.missing).toEqual(['w2']);
    expect(p.placed.map((x) => x.visual)).toEqual([
      expect.objectContaining({
        anchor: { startWord: 0, endWord: 2 },
        layout: 'split',
        data: { video: '/w/a.webm', startMs: 500 },
      }),
      expect.objectContaining({
        anchor: { startWord: 6, endWord: 11 },
        layout: 'full-screen',
        data: { video: '/b/own.mp4', startMs: 3000 },
      }),
    ]);
    expect(p.placed[0]?.crop.size).toEqual([1080, 810]);
    expect(p.openingReal).toBe(true);
    expect(p.warnings).toEqual(['2 distinct clips; the method aims for 12']);
  });

  it('warns when nothing real opens the reel', () => {
    const p = placeWindows(
      record({ windows: [win('w3', { candidate: 'c2', beat: 'r2', inSec: 3, outSec: 4 })] }),
    );
    expect(p.openingReal).toBe(false);
    expect(p.warnings[0]).toContain('first 5 s');
  });
});

describe('creditsText', () => {
  it('credits every creator with the URL and moment, and says permission is still needed', () => {
    const text = creditsText(record());
    expect(text).toContain(
      'Official Reveal: Part 1!: @makerc1 · https://youtu.be/c1xxxxxxxxx · used 10.0–11.5 s (r1), 30.0–31.0 s (r1)',
    );
    expect(text).toContain('Permission still needed: before posting, ask @makerc1 for permission');
    expect(text).not.toContain('ask you');
    expect(text).toContain('Sources:\nhttps://youtu.be/c1xxxxxxxxx\n/b/own.mp4');
  });

  it('limits credits to the windows named', () => {
    expect(creditsText(record(), ['w3'])).toContain('All footage is your own.');
  });
});
