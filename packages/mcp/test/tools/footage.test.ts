import { afterEach, describe, expect, it } from 'vitest';
import { createFakeBrollLibrary } from '../../src/adapters/fakes/fake-broll-library.adapter.js';
import type { BrollLibrary, FootageShot } from '../../src/ports/broll-library.port.js';
import { readFile } from 'node:fs/promises';
import { creditsPathFor } from '../../src/domain/footage-credits.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const PATH = '/fake/broll/trailer.mp4';

function shots(count: number, path = PATH): FootageShot[] {
  return Array.from({ length: count }, (_, k) => ({
    id: `shot:trailer.mp4#${String(k * 5000)}`,
    path,
    startMs: k * 5000,
    endMs: k * 5000 + 4000,
    luma: 100,
    motion: 0.05,
    title: false,
    tags: ['trailer'],
    width: 1920,
    height: 1080,
    crop: { top: 0.1, bottom: 0.1 },
    onWhite: true,
    scale: 0.7,
    soft: k === 1,
    sourceUrl: 'https://example.org/trailer',
  }));
}

function withFootage(count: number, pathOf: () => string = () => PATH): BrollLibrary {
  const report = (path: string) => ({
    files: [
      {
        file: 'trailer.mp4',
        path,
        durationMs: count * 5000,
        width: 1920,
        height: 1080,
        shots: shots(count, path),
        dropped: { short: 3, black: 1, static: 0, overlay: 2 },
      },
    ],
    maxUpscale: 1.3,
    pending: [],
    problems: [],
  });
  return { ...createFakeBrollLibrary(), footage: () => Promise.resolve(report(pathOf())) };
}

interface Command {
  visual: {
    id: string;
    template: string;
    layout: string;
    anchor: { startWord: number };
    data: { video: string; startMs: number; crop?: unknown; onWhite?: boolean; sourceUrl?: string };
  };
}

describe('source_broll with footage in the folder', () => {
  it('gives a picture beat fresh shots of the footage, muted video visuals cut to the line', async () => {
    h = await startHarness({ overrides: { broll: withFootage(8) } });
    const { analysisId } = await analyzedAndPlanned(h);
    const plan = await h.call('plan_broll', { analysisId });
    const result = await h.call('source_broll', {
      planBrollId: String(plan.structured['planBrollId']),
      approve: [{ id: 'b1', alt: 1 }],
    });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('b1 stock footage: ready');
    const commands = result.structured['commands'] as Command[];
    expect(commands.length).toBeGreaterThan(0);
    const starts = commands.map((c) => c.visual.data.startMs);
    expect(new Set(starts).size).toBe(starts.length);
    for (const { visual } of commands) {
      expect(visual).toMatchObject({ template: 'video', layout: 'full-screen' });
      expect(visual.data.video).toBe(PATH);
      expect(visual.data.startMs % 5000).toBeGreaterThan(0);
      expect(visual.data).toMatchObject({
        crop: { top: 0.1, bottom: 0.1 },
        onWhite: true,
        sourceUrl: 'https://example.org/trailer',
      });
      expect(Math.floor(visual.data.startMs / 5000)).not.toBe(1);
    }
    expect(result.text).toMatch(/a\. words \d+–\d+: shot:trailer\.mp4#\d+ from/u);
    expect(result.structured['picks']).toEqual([]);
  });
});

/** Footage whose even shots carry a caption at 60% height, like a subtitled news clip. */
function withCaptions(seen: number[][]): BrollLibrary {
  return {
    ...withFootage(8),
    findText: (req) => {
      seen.push([...req.atMs]);
      const shot = Math.floor((req.atMs[0] ?? 0) / 5000);
      const caption = {
        x: 0.3,
        y: 0.585,
        width: 0.4,
        height: 0.03,
        text: 'so let’s do',
        confidence: 1,
      };
      return Promise.resolve(req.atMs.map(() => (shot % 2 === 0 ? [caption] : [])));
    },
  };
}

describe('source_broll keeps burned-in text out', () => {
  it('checks each window’s first, middle and last frames and drops windows with captions', async () => {
    const seen: number[][] = [];
    h = await startHarness({ overrides: { broll: withCaptions(seen) } });
    const { analysisId } = await analyzedAndPlanned(h);
    const plan = await h.call('plan_broll', { analysisId });
    const result = await h.call('source_broll', {
      planBrollId: String(plan.structured['planBrollId']),
      approve: [{ id: 'b1', alt: 1 }],
    });
    const commands = result.structured['commands'] as Command[];
    expect(commands.length).toBeGreaterThan(0);
    for (const { visual } of commands) expect(Math.floor(visual.data.startMs / 5000) % 2).toBe(1);
    expect(seen[0]).toHaveLength(3);
    const [first, middle, last] = seen[0] ?? [];
    expect((first ?? 0) < (middle ?? 0) && (middle ?? 0) < (last ?? 0)).toBe(true);
    expect(result.text).toContain('dropped for burned-in text');
  });

  it('says so when the text could not be checked', async () => {
    const broll = { ...withFootage(8), findText: () => Promise.resolve(undefined) };
    h = await startHarness({ overrides: { broll } });
    const { analysisId } = await analyzedAndPlanned(h);
    const plan = await h.call('plan_broll', { analysisId });
    const result = await h.call('source_broll', {
      planBrollId: String(plan.structured['planBrollId']),
      approve: [{ id: 'b1', alt: 1 }],
    });
    expect(result.text).toContain('burned-in text not checked');
  });
});

describe('footage credits', () => {
  it('writes the source file, moment and original URL beside the reel', async () => {
    let trailer = PATH;
    h = await startHarness({ overrides: { broll: withFootage(8, () => trailer) } });
    trailer = await h.clip('trailer.mp4');
    const { analysisId, planId } = await analyzedAndPlanned(h);
    const plan = await h.call('plan_broll', { analysisId });
    const sourced = await h.call('source_broll', {
      planBrollId: String(plan.structured['planBrollId']),
      approve: [{ id: 'b1', alt: 1 }],
    });
    const revised = await h.call('revise', { planId, commands: sourced.structured['commands'] });
    let render = await h.call('render', { planId: String(revised.structured['planId']) });
    if (render.structured['outputPath'] === undefined)
      render = await untilDone(h, render.structured['jobId']);
    const reel = String(render.structured['outputPath']);
    const credits = await readFile(creditsPathFor(reel), 'utf8');
    expect(credits).toContain('Footage used in this reel');
    expect(credits).toMatch(
      /trailer\.mp4 at \d+\.\d+–\d+\.\d+ s; https:\/\/example\.org\/trailer/u,
    );
  });
});

describe('find_footage', () => {
  it('lists the shots per file with in-points for a piece length', async () => {
    h = await startHarness({ overrides: { broll: withFootage(2) } });
    const result = await h.call('find_footage', { lengthMs: 2000 });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('footage: 2 shots in 1 videos');
    expect(result.text).toContain(
      'trailer.mp4 (10.0 s, 1920×1080): 2 shots; left out 3 short, 1 black or fading, 0 still, 2 mostly bars, burned-in text or logo; 1 too soft (blown up past 1.3x), never used',
    );
    const [file] = result.structured['files'] as { shots: { id: string; inMs: number }[] }[];
    expect(file?.shots.map((s) => [s.id, s.inMs])).toEqual([
      ['shot:trailer.mp4#0', 1000],
      ['shot:trailer.mp4#5000', 6000],
    ]);
    const unknown = await h.call('find_footage', { file: 'nope.mp4' });
    expect(unknown.text).toContain('FOOTAGE_UNKNOWN');
  });

  it('says there is no folder in fake mode', async () => {
    h = await startHarness();
    const result = await h.call('find_footage', {});
    expect(result.isError).toBe(true);
    expect(result.text).toContain('FOOTAGE_OFF');
  });
});
