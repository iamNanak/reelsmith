/**
 * Phase 2 end to end through the real container and the MCP tools: a ~30 s speech clip →
 * analyze (ONNX face track) → plan_edit with two canvases, a punch-in, a grade, a sound effect
 * and a data visual → render → one MP4 per canvas at its canvas size → revise and undo.
 * REELSMITH_E2E_OUT=<dir> keeps the reels and a still of each (for review); otherwise a temp
 * folder is used and removed. Skips without the engine.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import { startHarness, untilDone, type Harness } from '../harness.js';
import {
  ffmpegPath,
  fixturePlan,
  makeSpeechClip,
  realEngineMissing,
  realEnv,
} from '../real-engine.js';

const run = promisify(execFile);
const missing = realEngineMissing();
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS * 2 });
const keep = process.env['REELSMITH_E2E_OUT'];
let home: string | undefined;
let h: Harness | undefined;

afterAll(async () => {
  await h?.close();
  if (keep === undefined && home !== undefined) await rm(home, { recursive: true, force: true });
});

async function analysed(harness: Harness, clipPath: string): Promise<Analysis> {
  let result = await harness.call('analyze', { clipPath, language: 'en' });
  if (result.structured['analysisId'] === undefined) {
    await untilDone(harness, result.structured['jobId']);
    result = await harness.call('analyze', { clipPath, language: 'en' });
  }
  const stored = await harness.container.services.work.loadAnalysis(
    String(result.structured['analysisId']),
  );
  if (!stored.ok) throw new Error(result.text);
  return stored.value.analysis;
}

function phase2Plan(analysis: Analysis) {
  const base = fixturePlan(analysis);
  const word = (i: number) => analysis.transcript.words[i]?.range.startMs ?? 0;
  return {
    ...base,
    canvases: ['9:16', '16:9'],
    camera: { moves: [{ id: 'punch-1', range: { startMs: word(2), endMs: word(9) }, scale: 1.3 }] },
    grade: { lutId: 'warm', strength: 0.8 },
    audio: { sfx: [{ id: 'sfx-1', trackId: 'whoosh', atMs: word(10), gainDb: -6 }] },
    visuals: [
      {
        id: 'viz-1',
        template: 'stat-counter',
        anchor: { startWord: 10, endWord: 14 },
        layout: 'lower-plate',
        data: { value: 3, label: 'reels a day' },
      },
    ],
  };
}

async function probeSize(path: string): Promise<string> {
  const ffprobe = ffmpegPath().replace(/ffmpeg$/, 'ffprobe');
  const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height'];
  const { stdout } = await run(ffprobe, [...args, '-of', 'csv=p=0', path]);
  return stdout.trim().replace(',', 'x');
}

async function still(video: string, atMs: number, out: string): Promise<string> {
  const at = (atMs / 1000).toFixed(2);
  await run(ffmpegPath(), ['-v', 'error', '-y', '-ss', at, '-i', video, '-frames:v', '1', out]);
  return out;
}

/** A still mid punch-in and one on the visual, from every output. */
function stillsOf(analysis: Analysis, outputs: readonly { outputPath: string }[]) {
  // Output times: nothing is cut, so source ms are output ms.
  const at = (i: number) => analysis.transcript.words[i]?.range.startMs ?? 0;
  const moments = { punch: Math.round((at(2) + at(9)) / 2), visual: at(12) + 400 };
  return Promise.all(
    outputs.flatMap((o) =>
      Object.entries(moments).map(([name, atMs]) =>
        still(o.outputPath, atMs, `${o.outputPath}.${name}.jpg`),
      ),
    ),
  );
}

async function rendered(harness: Harness, planId: string) {
  const submitted = await harness.call('render', { planId });
  return submitted.structured['state'] === 'succeeded'
    ? submitted
    : untilDone(harness, submitted.structured['jobId']);
}

describe.skipIf(missing !== undefined)(`Phase 2 end to end (${missing ?? 'ready'})`, () => {
  it('renders 9:16 and 16:9 with a punch-in, a grade, a sound effect and a visual', async () => {
    home = keep ?? (await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-e2e-'))));
    await mkdir(home, { recursive: true });
    h = await startHarness({ home, waitMs: 50_000, realEnv: realEnv() });
    const clipPath = await makeSpeechClip(home, { name: 'e2e-take.mp4', repeat: 5 });
    const started = performance.now();
    const analysis = await analysed(h, clipPath);
    const analysedAt = performance.now();
    const planned = await h.call('plan_edit', { plan: phase2Plan(analysis) });
    expect(planned.isError, planned.text).toBe(false);
    const planId = String(planned.structured['planId']);
    const done = await rendered(h, planId);
    const renderedAt = performance.now();
    expect(done.structured['state'], done.text).toBe('succeeded');
    const outputs = done.structured['outputs'] as { canvas: string; outputPath: string }[];
    expect(outputs.map((o) => o.canvas)).toEqual(['9:16', '16:9']);
    expect(await probeSize(outputs[0]?.outputPath ?? '')).toBe('1080x1920');
    expect(await probeSize(outputs[1]?.outputPath ?? '')).toBe('1920x1080');

    const stills = await stillsOf(analysis, outputs);
    const seconds = (ms: number) => (ms / 1000).toFixed(1);
    process.stderr.write(
      `e2e: clip ${seconds(analysis.media.durationMs)} s, analyze ${seconds(analysedAt - started)} s, render ${seconds(renderedAt - analysedAt)} s\n` +
        `e2e: faces ${analysis.faces ?? 'none'}, person mask ${analysis.masks.person}\n` +
        `e2e: stills ${stills.join(' | ')}\ne2e: ${done.text.replace(/\n/g, '\ne2e: ')}\n`,
    );

    const revised = await h.call('revise', {
      planId,
      commands: [{ op: 'clear_grade' }, { op: 'remove_sfx', id: 'sfx-1' }],
    });
    expect(revised.isError, revised.text).toBe(false);
    const undone = await h.call('undo', { planId: String(revised.structured['planId']) });
    expect(undone.structured['planId']).toBe(planId);
  });
});
