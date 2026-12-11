import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ok, type Analysis, type TimeRange } from '@reelsmith/schema';
import { createFakeClipCutter } from '../../src/adapters/fakes/fake-clip-cutter.adapter.js';
import type { ClipAnalyzer } from '../../src/ports/clip-analyzer.port.js';
import type { ClipCutter } from '../../src/ports/clip-cutter.port.js';
import { longTalk } from '../clip-analysis.js';
import { timedWords } from '../clip-words.js';
import { exampleAnalysis } from '../fixtures.js';
import { startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

/** About four minutes: the two-minute talk given twice, as a recorded stream repeats. */
const words = timedWords(`${longTalk()} | | | ${longTalk()}`, { startMs: 400 });
const SOURCE_MS = (words.at(-1)?.range.endMs ?? 0) + 1_000;

function analysisOf(path: string, id: string, at: TimeRange): Analysis {
  const example = exampleAnalysis();
  const inside = words
    .filter((w) => w.range.startMs >= at.startMs && w.range.endMs <= at.endMs)
    .map((w, i) => ({
      ...w,
      i,
      range: { startMs: w.range.startMs - at.startMs, endMs: w.range.endMs - at.startMs },
    }));
  return {
    ...example,
    id,
    media: { ...example.media, path, durationMs: at.endMs - at.startMs },
    transcript: { ...example.transcript, words: inside },
    speech: [],
    suggestedCuts: [],
  };
}

/** The long source analyses whole; a cut file analyses as the span the cutter cut. */
function world() {
  const spans = new Map<string, TimeRange>();
  const cuts: string[] = [];
  const fake = createFakeClipCutter();
  const cutter: ClipCutter = {
    cut: async (req) => {
      cuts.push(req.outPath);
      spans.set(req.outPath, { startMs: req.startMs, endMs: req.endMs });
      return fake.cut(req);
    },
  };
  const analyzer: ClipAnalyzer = {
    analyze: (req) => {
      const span = spans.get(req.path);
      const id = span === undefined ? 'an-long' : `an-cut-${String(spans.size)}`;
      const at = span ?? { startMs: 0, endMs: SOURCE_MS };
      return Promise.resolve(ok(analysisOf(req.path, id, at)));
    },
  };
  return { cutter, analyzer, cuts };
}

async function analysedLong(w = world()): Promise<string> {
  h = await startHarness({ overrides: { analyzer: w.analyzer, cutter: w.cutter } });
  const clipPath = await h.clip('stream.mp4', 'x'.repeat(2_000));
  let analyzed = await h.call('analyze', { clipPath });
  if (analyzed.structured['analysisId'] === undefined) {
    await untilDone(h, analyzed.structured['jobId']);
    analyzed = await h.call('analyze', { clipPath });
  }
  return String(analyzed.structured['analysisId']);
}

describe('a source longer than 3 minutes', () => {
  it('cannot be planned whole: plan_edit points to find_clips and clip_to_plan', async () => {
    expect(SOURCE_MS).toBeGreaterThan(180_000);
    const analysisId = await analysedLong();
    const planned = await h.call('plan_edit', {
      plan: {
        version: 1,
        source: { kind: 'clip', path: `${h.home}/clips/stream.mp4`, analysisId },
        canvases: ['9:16'],
        style: { id: 'billboard-fixture' },
      },
    });
    expect(planned.isError).toBe(true);
    expect(planned.text).toContain('SOURCE_TOO_LONG');
    expect(planned.text).toContain('find_clips');
  });

  it('finds each repeated talk once and says what it skipped', async () => {
    const analysisId = await analysedLong();
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 6 });
    expect(found.isError).toBe(false);
    const analyzed = await h.call('analyze', { clipPath: `${h.home}/clips/stream.mp4` });
    expect(analyzed.text).toMatch(/long video \(4\.\d min\): .*find_clips/u);
    expect(found.text).toMatch(/repeats skipped: \d+ spans say nearly the same words/u);
    expect(Number(found.structured['repeatsSkipped'])).toBeGreaterThan(0);
    const clips = found.structured['clips'] as { text: string }[];
    const openings = clips.map((clip) => clip.text.split(' ').slice(0, 8).join(' '));
    expect(new Set(openings).size).toBe(openings.length);
  });

  it('cuts the clip into its own file, plans on it and renders it named after the clip', async () => {
    const w = world();
    const analysisId = await analysedLong(w);
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 1 });
    const clipId = String((found.structured['clips'] as { id: string }[])[0]?.id);
    let planned = await h.call('clip_to_plan', { analysisId, clipId, title: 'Why stores fail' });
    if (planned.structured['planId'] === undefined) {
      await untilDone(h, planned.structured['jobId']);
      planned = await h.call('clip_to_plan', { analysisId, clipId, title: 'Why stores fail' });
    }
    expect(planned.isError).toBe(false);
    const cutPath = join(h.home, '.work', 'an-long', 'cuts', clipId, 'stream.mp4');
    expect(w.cuts).toEqual([cutPath]);
    expect(planned.text).toContain(`cut: ${cutPath}`);
    const planId = String(planned.structured['planId']);
    const rendered = await untilDone(h, (await h.call('render', { planId })).structured['jobId']);
    expect(rendered.structured['state']).toBe('succeeded');
    expect(String(rendered.structured['outputPath']).endsWith(`stream ${clipId}.mp4`)).toBe(true);
    const again = await h.call('clip_to_plan', { analysisId, clipId, title: 'Why stores fail' });
    expect(again.structured['planId']).toBe(planId);
    expect(w.cuts).toHaveLength(1);
  });
});
