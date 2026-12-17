import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
});

afterEach(async () => {
  await h.close();
});

const visual = {
  id: 'viz-1',
  template: 'stat-counter',
  anchor: { startWord: 10, endWord: 12 },
  layout: 'lower-plate',
  data: { value: 100, label: 'first orders' },
};

const phase2 = {
  canvases: ['9:16', '16:9'],
  camera: { moves: [{ id: 'punch-1', range: { startMs: 600, endMs: 1800 }, scale: 1.2 }] },
  grade: { lutId: 'warm', strength: 0.6 },
  visuals: [visual],
};

describe('render with Phase 2 plan fields', () => {
  it('renders one file per canvas and lists them; look picks a canvas', async () => {
    const { planId, clipPath } = await analyzedAndPlanned(h, phase2);
    const done = await h.call('render', { planId });
    const finished =
      done.structured['state'] === 'succeeded'
        ? done
        : await untilDone(h, done.structured['jobId']);
    expect(finished.structured['outputs']).toEqual([
      {
        canvas: '9:16',
        outputPath: join(h.home, clipName(clipPath, '')),
        shareOutputPath: join(h.home, clipName(clipPath, '')),
      },
      {
        canvas: '16:9',
        outputPath: join(h.home, clipName(clipPath, ' 16x9')),
        shareOutputPath: join(h.home, clipName(clipPath, ' 16x9')),
      },
    ]);
    expect(finished.text).toContain(`output 16:9: ${join(h.home, clipName(clipPath, ' 16x9'))}`);
    for (const out of finished.structured['outputs'] as { outputPath: string }[]) {
      expect(existsSync(out.outputPath)).toBe(true);
    }
    const jobId = String(finished.structured['jobId']);
    const wide = await h.call('look', { jobId, canvas: '16:9', atMs: [500] });
    expect(wide.text).toContain(' 16x9.mp4');
    const missing = await h.call('look', { jobId, canvas: '1:1', atMs: [500] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('CANVAS_NOT_RENDERED');
  });

  it('never overwrites an earlier file of any canvas', async () => {
    const { planId, clipPath } = await analyzedAndPlanned(h, phase2);
    await writeFile(join(h.home, clipName(clipPath, ' 16x9')), 'an earlier reel');
    const done = await untilDone(h, (await h.call('render', { planId })).structured['jobId']);
    expect(done.structured['outputs']).toEqual([
      {
        canvas: '9:16',
        outputPath: join(h.home, clipName(clipPath, ' (2)')),
        shareOutputPath: join(h.home, clipName(clipPath, ' (2)')),
      },
      {
        canvas: '16:9',
        outputPath: join(h.home, clipName(clipPath, ' 16x9 (2)')),
        shareOutputPath: join(h.home, clipName(clipPath, ' 16x9 (2)')),
        previousPath: join(h.home, clipName(clipPath, ' 16x9')),
      },
    ]);
    expect(done.text).toContain(`new file: ${join(h.home, clipName(clipPath, ' 16x9 (2)'))}`);
    expect(done.text).not.toContain(`new file: ${join(h.home, clipName(clipPath, ' (2)'))}`);
  });

  it('keeps a 9:16-only plan to one file with the Phase 1 name', async () => {
    const { planId, clipPath } = await analyzedAndPlanned(h);
    const done = await untilDone(h, (await h.call('render', { planId })).structured['jobId']);
    expect(done.structured['outputPath']).toBe(join(h.home, clipName(clipPath, '')));
    expect(done.structured['outputs']).toHaveLength(1);
  });
});

describe('plan_edit with Phase 2 fields', () => {
  it('accepts canvases, camera, grade, sound effects and visuals that exist', async () => {
    const sfx = [{ id: 'sfx-1', trackId: 'whoosh', atMs: 600, gainDb: -8 }];
    const ids = await analyzedAndPlanned(h, { ...phase2, audio: { sfx } });
    expect(ids.planId).toMatch(/^pl-/);
  });

  it('checks visuals with viz on every canvas and unknown asset ids with a did-you-mean', async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const plan = h.plan(clipPath, analysisId, {
      grade: { lutId: 'wram' },
      audio: { sfx: [{ id: 'sfx-1', trackId: 'pops', atMs: 600 }] },
      visuals: [{ ...visual, template: 'stat-countr' }],
    });
    const result = await h.call('plan_edit', { plan });
    expect(result.isError).toBe(true);
    const issues = result.structured['issues'] as { code: string; path: string; hint?: string }[];
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['SFX_NOT_FOUND', 'audio.sfx[0].trackId'],
      ['LUT_NOT_FOUND', 'grade.lutId'],
      ['UNKNOWN_TEMPLATE', 'visuals[0].template'],
    ]);
    expect(result.text).toContain('Did you mean "warm"?');
    expect(result.text).toContain('Did you mean "stat-counter"?');
  });

  it('rejects a visual that reaches into the caption band, unless captions are off', async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const steps = [0, 1, 2, 3, 4].map((i) => `Step ${String(i)} cut every long pause now`);
    const tall = { ...visual, template: 'steps-list', layout: 'full-screen' };
    const visuals = [{ ...tall, data: { title: 'Steps', steps } }];
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, { visuals }) });
    expect(result.isError).toBe(true);
    const issues = result.structured['issues'] as {
      code: string;
      path: string;
      severity: string;
    }[];
    // Every issue, warnings included: the tall list's text also starts under the apps' top bar.
    expect(issues.map((issue) => [issue.code, issue.path, issue.severity])).toEqual([
      ['OUTSIDE_SAFE_AREA', 'visuals[0].data', 'error'],
      ['VISUAL_UNDER_APP_UI', 'visuals[0].layout', 'warning'],
    ]);
    const captions = { enabled: false };
    const off = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals, captions }),
    });
    expect(off.isError).toBe(false);
  });

  it('rejects an unknown style profile and warns about a visual image', async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const before = {
      ...visual,
      template: 'before-after',
      data: { before: { label: 'Old', image: '/x/old.png' }, after: { label: 'New', value: 2 } },
    };
    const plan = h.plan(clipPath, analysisId, {
      style: { id: 'billboard', slots: {}, profileId: 'nobody' },
      visuals: [before],
    });
    const result = await h.call('plan_edit', { plan });
    const codes = (result.structured['issues'] as { code: string }[]).map((issue) => issue.code);
    expect(codes).toContain('STYLE_PROFILE_NOT_FOUND');
    expect(codes).toContain('VISUAL_IMAGE_MISSING');
  });
});

describe('music tracks fetched on demand', () => {
  it('accepts a catalogue track that is not installed, warning with the install_assets call', async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const music = { id: 'music-1', trackId: 'trailer-01' };
    const plan = h.plan(clipPath, analysisId, { audio: { music } });
    const result = await h.call('plan_edit', { plan });
    expect(result.isError).toBe(false);
    expect(result.structured['planId']).toBeDefined();
    expect(result.text).toContain('ASSET_NOT_INSTALLED');
    expect(result.text).toContain('install_assets {"ids":["music:trailer-01"]}');
  });

  it('rejects a track that is not in the catalogue, with a did-you-mean', async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const music = { id: 'music-1', trackId: 'trailer-1' };
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { audio: { music } }),
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('MUSIC_TRACK_NOT_FOUND');
    expect(result.text).toContain('Did you mean "trailer-01"?');
  });
});

describe('list_assets and find_visual_moments', () => {
  it('lists every id a plan can name', async () => {
    const result = await h.call('list_assets', {});
    expect(result.isError).toBe(false);
    expect(result.structured).toMatchObject({
      styles: [{ id: 'billboard' }],
      luts: [{ id: 'neutral' }, { id: 'warm' }],
      profiles: [],
      canvases: ['9:16', '16:9', '1:1', '4:5', '4:3'],
    });
    const templates = result.structured['templates'] as { id: string }[];
    expect(templates.map((t) => t.id)).toContain('stat-counter');
    expect(result.text).toContain('sound effects (audio.sfx[].trackId), real CC0');
    expect(result.text).toContain('  whoosh: whoosh-1, whoosh-2');
    expect(result.text).toContain('older ids: whoosh = whoosh-1');
    expect(result.structured['musicTracks']).toMatchObject([
      { id: 'lofi-warm-01', installed: true, sizeBytes: 2e6, firstBeatMs: 240 },
      { id: 'trailer-01', installed: false, sizeBytes: 4e6 },
    ]);
    expect(result.text).toContain(
      'trailer-01 (Big trailer (fake); cinematic; 100 bpm, first beat 0 ms; 60 s; not installed, 4.0 MB download)',
    );
    expect(result.text).toContain('install_assets {"ids":["music:<id>"]}');
  });

  it("suggests visual moments from an analysis's transcript", async () => {
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const result = await h.call('find_visual_moments', { analysisId });
    expect(result.isError).toBe(false);
    expect(result.structured).toMatchObject({ analysisId, moments: [] });
    expect(result.text).toContain('moments (0)');
    const unknown = await h.call('find_visual_moments', { analysisId: 'an-nope' });
    expect(unknown.text).toContain('ANALYSIS_NOT_FOUND');
  });
});

function clipName(clipPath: string, suffix: string): string {
  const base = basename(clipPath);
  return `${base.replace(/\.[^.]+$/, '')}${suffix}.mp4`;
}
