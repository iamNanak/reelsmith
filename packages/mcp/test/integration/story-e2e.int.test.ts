/**
 * Story mode end to end through the real container and the MCP tools: a ~60-word script →
 * story (backdrop + paced analysis) → plan_edit with two canvases, captions, the featured
 * word, a data visual and a sound effect → render → 9:16 and 16:9 MP4s, checked for size,
 * length and loudness. A second case reads the same script with a voiceover (macOS `say`),
 * timed by whisper. REELSMITH_E2E_OUT=<dir> keeps the reels and stills; otherwise a temp
 * folder is used and removed. The paced case needs only ffmpeg on macOS.
 */
import { execFile, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import { startHarness, untilDone, type Harness } from '../harness.js';
import { FIXTURE_STYLE_ID, ffmpegPath, realEngineMissing, realEnv } from '../real-engine.js';

const run = promisify(execFile);
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS * 2 });
const keep = process.env['REELSMITH_E2E_OUT'];
const ffmpegMissing = spawnSync(ffmpegPath(), ['-version']).status !== 0;
const pacedMissing = process.platform !== 'darwin' || ffmpegMissing;
const voiceMissing = realEngineMissing();
const homes: string[] = [];
const harnesses: Harness[] = [];

afterAll(async () => {
  await Promise.all(harnesses.map((harness) => harness.close()));
  if (keep === undefined) {
    await Promise.all(homes.map((dir) => rm(dir, { recursive: true, force: true })));
  }
});

const STORY_SCRIPT = `Most people sleep badly, and it costs them. In 2015, adults slept about seven hours a night; by 2025 that number fell to six.
That is a 14% drop in ten years. Three habits fix it: dim the lights after nine, keep the room cool, and leave your phone outside. Try it for 30 days and feel the difference.`;

async function harness(name: string): Promise<Harness> {
  const home = keep ?? (await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-story-'))));
  const dir = keep === undefined ? home : join(home, name);
  await mkdir(dir, { recursive: true });
  homes.push(dir);
  const h = await startHarness({ home: dir, waitMs: 50_000, realEnv: realEnv() });
  harnesses.push(h);
  return h;
}

async function told(h: Harness, args: Record<string, unknown>) {
  const first = await h.call('story', args);
  if (first.structured['analysisId'] !== undefined) return first;
  await untilDone(h, first.structured['jobId']);
  return h.call('story', args);
}

async function loadAnalysis(h: Harness, id: unknown): Promise<Analysis> {
  const stored = await h.container.services.work.loadAnalysis(String(id));
  if (!stored.ok) throw new Error(stored.error.message);
  return stored.value.analysis;
}

/** Index of the longest word (the first on ties): the featured word. */
function longestWord(analysis: Analysis): number {
  const lengths = analysis.transcript.words.map((word) => word.text.length);
  return lengths.indexOf(Math.max(...lengths));
}

/** The starter plan, finished as an agent would: slots, a visual on "14%", a whoosh. */
function finishedPlan(starter: Record<string, unknown>, analysis: Analysis) {
  const words = analysis.transcript.words;
  const at = words.findIndex((word) => word.text.startsWith('14%'));
  const visual = Math.max(at, 0);
  const featured = longestWord(analysis);
  return {
    ...starter,
    canvases: ['9:16', '16:9'],
    captions: { enabled: true, emphasis: [visual], overrides: [] },
    style: {
      id: FIXTURE_STYLE_ID,
      slots: { featured: [{ id: 'f-1', anchor: { startWord: featured, endWord: featured } }] },
    },
    audio: {
      sfx: [
        { id: 'sfx-1', trackId: 'whoosh', atMs: words[visual]?.range.startMs ?? 0, gainDb: -6 },
      ],
    },
    visuals: [
      {
        id: 'viz-1',
        template: 'stat-counter',
        anchor: { startWord: visual, endWord: Math.min(visual + 3, words.length - 1) },
        layout: 'full-screen',
        data: { value: 14, unit: '%', label: 'less sleep in ten years' },
      },
    ],
  };
}

async function probe(path: string): Promise<{ size: string; durationMs: number }> {
  const ffprobe = ffmpegPath().replace(/ffmpeg$/, 'ffprobe');
  const { stdout } = await run(ffprobe, [
    ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height'],
    ...['-show_entries', 'format=duration', '-of', 'json', path],
  ]);
  const json = JSON.parse(stdout) as {
    streams: { width: number; height: number }[];
    format: { duration: string };
  };
  const stream = json.streams[0];
  return {
    size: `${String(stream?.width)}x${String(stream?.height)}`,
    durationMs: Math.round(Number(json.format.duration) * 1000),
  };
}

/** Integrated loudness (LUFS) and true peak (dBTP) by ffmpeg's EBU R128 meter. */
function loudness(path: string): { lufs: number; peak: number } {
  const result = spawnSync(
    ffmpegPath(),
    ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const summary = result.stderr.slice(result.stderr.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  return { lufs, peak };
}

async function stills(analysis: Analysis, outputs: readonly { outputPath: string }[]) {
  const at = (i: number) => analysis.transcript.words[i]?.range.startMs ?? 0;
  const visual = analysis.transcript.words.findIndex((word) => word.text.startsWith('14%'));
  const moments = { opening: at(1) + 100, visual: at(Math.max(visual, 0)) + 900 };
  return Promise.all(
    outputs.flatMap((o) =>
      Object.entries(moments).map(async ([name, atMs]) => {
        const out = `${o.outputPath}.${name}.jpg`;
        const args = ['-v', 'error', '-y', '-ss', (atMs / 1000).toFixed(2), '-i', o.outputPath];
        await run(ffmpegPath(), [...args, '-frames:v', '1', out]);
        return out;
      }),
    ),
  );
}

async function renderStory(h: Harness, args: Record<string, unknown>) {
  const started = performance.now();
  const story = await told(h, args);
  expect(story.isError, story.text).toBe(false);
  const toldAt = performance.now();
  const analysis = await loadAnalysis(h, story.structured['analysisId']);
  const plan = finishedPlan(story.structured['starterPlan'] as Record<string, unknown>, analysis);
  const planned = await h.call('plan_edit', { plan });
  expect(planned.isError, planned.text).toBe(false);
  const submitted = await h.call('render', { planId: String(planned.structured['planId']) });
  const done =
    submitted.structured['state'] === 'succeeded'
      ? submitted
      : await untilDone(h, submitted.structured['jobId']);
  expect(done.structured['state'], done.text).toBe('succeeded');
  const seconds = { story: (toldAt - started) / 1000, render: (performance.now() - toldAt) / 1000 };
  const outputs = done.structured['outputs'] as { canvas: string; outputPath: string }[];
  return { story, analysis, outputs, seconds, done };
}

async function checkOutputs(run: Awaited<ReturnType<typeof renderStory>>, label: string) {
  const { analysis, outputs } = run;
  expect(outputs.map((o) => o.canvas)).toEqual(['9:16', '16:9']);
  const facts = await Promise.all(outputs.map((o) => probe(o.outputPath)));
  expect(facts.map((f) => f.size)).toEqual(['1080x1920', '1920x1080']);
  for (const fact of facts) {
    expect(Math.abs(fact.durationMs - analysis.media.durationMs)).toBeLessThan(100);
  }
  const levels = outputs.map((o) => loudness(o.outputPath));
  const shots = await stills(analysis, outputs);
  process.stderr.write(
    `${label}: ${String(analysis.transcript.words.length)} words, ${(analysis.media.durationMs / 1000).toFixed(1)} s, ` +
      `story ${run.seconds.story.toFixed(1)} s, render ${run.seconds.render.toFixed(1)} s\n` +
      `${label}: loudness ${levels.map((l) => `${String(l.lufs)} LUFS / ${String(l.peak)} dBTP`).join(' | ')}\n` +
      `${label}: stills ${shots.join(' | ')}\n`,
  );
  return levels;
}

describe.skipIf(pacedMissing)('story end to end, paced', () => {
  it('turns a ~60-word script into 9:16 and 16:9 reels with captions and a visual', async () => {
    const h = await harness('paced');
    const result = await renderStory(h, {
      script: STORY_SCRIPT,
      title: 'Sleep story',
      styleId: FIXTURE_STYLE_ID,
    });
    expect(result.analysis.transcript.model).toBe('reading-pace-160wpm');
    expect(result.analysis.suggestedCuts).toEqual([]);
    const levels = await checkOutputs(result, 'story paced');
    for (const level of levels) {
      // The only sound is the whoosh: loud enough to measure, normalised like any reel.
      expect(level.lufs).toBeGreaterThan(-15.5);
      expect(level.lufs).toBeLessThan(-12.5);
      expect(level.peak).toBeLessThanOrEqual(-0.9);
    }
  });
});

describe.skipIf(voiceMissing !== undefined)('story end to end, voiceover', () => {
  it('times the words from a voiceover and normalises the voice to -14 LUFS', async () => {
    const h = await harness('voiced');
    const voice = join(h.home, 'voiceover.aiff');
    await run('say', ['-o', voice, STORY_SCRIPT]);
    const result = await renderStory(h, { script: STORY_SCRIPT, voiceoverPath: voice });
    expect(result.analysis.transcript.words.length).toBeGreaterThan(40);
    expect(result.analysis.masks.person).toBe('none');
    const levels = await checkOutputs(result, 'story voiceover');
    for (const level of levels) {
      expect(Math.abs(level.lufs + 14)).toBeLessThan(1);
      expect(level.peak).toBeLessThanOrEqual(-0.9);
    }
  });
});
