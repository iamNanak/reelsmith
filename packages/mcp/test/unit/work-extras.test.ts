import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STYLE_PROFILE_VERSION, type RenderReport } from '@reelsmith/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFsWorkStore } from '../../src/adapters/fs-work-store.adapter.js';
import { jobWarnings, resultLines } from '../../src/adapters/tools/job-result-text.js';
import { reelFileNames, withCopyNumber } from '../../src/domain/naming.js';
import type { LearnedStyleResult } from '../../src/ports/style-learner.port.js';
import type { WorkStore } from '../../src/ports/work-store.port.js';

let home: string;
let work: WorkStore;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-extras-')));
  work = createFsWorkStore(home);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('reel file names per canvas', () => {
  it('keeps 9:16 as the Phase 1 name and adds the shape for the others', () => {
    expect(reelFileNames('/x/take1.mov', ['9:16', '16:9', '4:5'])).toEqual([
      'take1.mp4',
      'take1 16x9.mp4',
      'take1 4x5.mp4',
    ]);
    expect(withCopyNumber('take1 16x9.mp4', 2)).toBe('take1 16x9 (2).mp4');
    expect(withCopyNumber('take1.mp4', 1)).toBe('take1.mp4');
  });

  it('picks one copy number that is free for every canvas', async () => {
    await writeFile(join(home, 'take1 16x9.mp4.part'), '');
    await writeFile(join(home, 'take1 (2).mp4'), '');
    expect(await work.freeReelPaths(['take1.mp4', 'take1 16x9.mp4'])).toEqual([
      join(home, 'take1 (3).mp4'),
      join(home, 'take1 16x9 (3).mp4'),
    ]);
  });

  it('never puts a new reel beside an old share copy', async () => {
    await writeFile(join(home, 'take1 share.mp4'), '');
    expect(await work.freeReelPath('take1.mp4')).toBe(join(home, 'take1 (2).mp4'));
    await writeFile(join(home, 'take1 16x9 (2) share.mp4.part'), '');
    expect(await work.freeReelPaths(['take1.mp4', 'take1 16x9.mp4'])).toEqual([
      join(home, 'take1 (3).mp4'),
      join(home, 'take1 16x9 (3).mp4'),
    ]);
  });
});

describe('style profiles and edit histories on disk', () => {
  const learned: LearnedStyleResult = {
    profile: {
      version: STYLE_PROFILE_VERSION,
      id: 'ali',
      name: 'Ali',
      reels: 3,
      cuts: { perMinute: 20, medianShotMs: 2500 },
      captions: { yFraction: 0.6, case: 'upper' },
      music: { present: false },
    },
    warnings: [],
    reels: [],
  };

  it('saves, lists and loads a profile; an unknown id has a hint', async () => {
    await work.saveStyleProfile(learned);
    expect(await work.listStyleProfileIds()).toEqual(['ali']);
    expect(await work.loadStyleProfile('ali')).toEqual({ ok: true, value: learned });
    const missing = await work.loadStyleProfile('bob');
    expect(!missing.ok && missing.error.code).toBe('STYLE_PROFILE_NOT_FOUND');
    expect(!missing.ok && missing.error.hint).toContain('clone_style');
  });

  it('round-trips a history and ignores a broken one', async () => {
    const log = { version: 1 as const, entries: [{ planId: 'pl-a', description: 'x' }], cursor: 0 };
    await work.saveRevisions('an-1', log);
    expect(await work.loadRevisions('an-1')).toEqual(log);
    await writeFile(join(home, '.work', 'an-1', 'revisions.json'), '{"version":1,"cursor":4}');
    expect(await work.loadRevisions('an-1')).toBeUndefined();
    expect(await work.loadRevisions('../etc')).toBeUndefined();
  });
});

describe('job result text', () => {
  const report = (path: string, code: string): RenderReport => ({
    version: 1,
    outputPath: path,
    durationMs: 1000,
    frameRate: { num: 30, den: 1 },
    frames: 30,
    captionEvents: [],
    cueEvents: [],
    stageMs: {},
    issues: [{ severity: 'warning', code, path: '', message: `${code} happened` }],
  });

  it('lists every canvas and says each warning once', () => {
    const result = {
      outputPath: '/r/a.mp4',
      report: report('/r/a.mp4', 'SFX_CUT'),
      outputs: [
        { canvas: '9:16' as const, outputPath: '/r/a.mp4', report: report('/r/a.mp4', 'SFX_CUT') },
        {
          canvas: '1:1' as const,
          outputPath: '/r/a 1x1.mp4',
          report: report('/r/a 1x1.mp4', 'SFX_CUT'),
        },
      ],
    };
    expect(jobWarnings(result).map((issue) => issue.code)).toEqual(['SFX_CUT']);
    const lines = resultLines(result);
    expect(lines.slice(0, 2)).toEqual(['output 9:16: /r/a.mp4', 'output 1:1: /r/a 1x1.mp4']);
    expect(lines.join('\n')).toContain('WARNING SFX_CUT');
  });
});

describe('brand vocabulary file', () => {
  it('is empty until saved, then round-trips', async () => {
    expect(await work.loadBrandTerms()).toEqual([]);
    const terms = [{ term: 'Reelsmith', soundsLike: ['real smith'] }, { term: 'OpenAI' }];
    await work.saveBrandTerms(terms);
    expect(await work.loadBrandTerms()).toEqual(terms);
  });

  it('reads a damaged file as empty instead of failing', async () => {
    await mkdir(join(home, '.work'), { recursive: true });
    await writeFile(join(home, '.work', 'brand-vocabulary.json'), '{"version":1,"terms":[{}]}');
    expect(await work.loadBrandTerms()).toEqual([]);
  });
});

describe('files analyze writes beside an analysis', () => {
  it('reads the face track and treats a missing or broken file as none', async () => {
    const dir = join(home, '.work', 'an-1');
    await mkdir(dir, { recursive: true });
    const track = { version: 1, samples: [{ atMs: 0, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }] };
    await writeFile(join(dir, 'face-track.json'), JSON.stringify(track));
    await writeFile(join(dir, 'cut-notes.json'), '{"version": 2}');
    expect(await work.loadFaceTrack('an-1')).toEqual(track);
    expect(await work.loadCutNotes('an-1')).toBeUndefined();
    expect(await work.loadFaceTrack('an-2')).toBeUndefined();
    expect(await work.loadFaceTrack('../etc')).toBeUndefined();
  });
});

describe('burned-in captions beside an analysis', () => {
  const burned = {
    found: true,
    centerFraction: 0.72,
    hitRatio: 0.75,
    framesSampled: 12,
    changeScore: 0.8,
  };

  it('saves and loads the check or its failure, and treats a missing, broken or unsafe one as none', async () => {
    expect(await work.loadBurnedCaptions('an-1')).toBeUndefined();
    await work.saveBurnedCaptions('an-1', burned);
    expect(await work.loadBurnedCaptions('an-1')).toEqual(burned);
    await writeFile(join(home, '.work', 'an-1', 'burned-captions.json'), '{"version": 2}');
    expect(await work.loadBurnedCaptions('an-1')).toBeUndefined();
    await work.saveBurnedCaptions('an-2', { status: 'unknown', reason: 'TIMEOUT: over 10000 ms' });
    expect(await work.loadBurnedCaptions('an-2')).toEqual({
      status: 'unknown',
      reason: 'TIMEOUT: over 10000 ms',
    });
    await work.saveBurnedCaptions('../etc', burned);
    expect(await work.loadBurnedCaptions('../etc')).toBeUndefined();
  });
});
