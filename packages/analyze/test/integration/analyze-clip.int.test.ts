import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnalysisSchema, checkPlanAgainstAnalysis, EditPlanSchema } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeAnalyzeDeps } from '../../src/adapters/node-deps.adapter.js';
import { createAnalyzer } from '../../src/application/analyze-clip.js';
import { bin, clip, model, modelsDir } from './env.js';

const clips = [
  {
    id: 'talking-head-01',
    path: clip('talking-head-01', 'webm'),
    frameRate: { num: 30000, den: 1001 },
  },
  {
    id: 'fillers-pauses-01',
    path: clip('fillers-pauses-01', 'ogv'),
    frameRate: { num: 24, den: 1 },
  },
];
const ready =
  Object.values(bin).every((path) => path !== undefined) &&
  model('ggml-small.bin') !== undefined &&
  model('ggml-silero-v6.2.0.bin') !== undefined &&
  clips.every((entry) => entry.path !== undefined);

let work = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-analyze-'));
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe.skipIf(!ready)('analyzeClip on real golden clips', () => {
  it.each(clips)('$id gives a schema-valid analysis with media.frameRate', async (entry) => {
    const analyzer = createAnalyzer(await createNodeAnalyzeDeps({ modelDirs: [modelsDir] }));
    const started = Date.now();
    const result = await analyzer.analyzeClip({ path: entry.path ?? '', workDir: work });
    const seconds = (Date.now() - started) / 1000;
    if (!result.ok) {
      throw new Error(`${result.error.code}: ${result.error.message}`);
    }
    const analysis = AnalysisSchema.parse(result.value);
    expect(analysis.media.frameRate).toEqual(entry.frameRate);
    expect(analysis.transcript.words.length).toBeGreaterThan(50);
    expect(analysis.speech.length).toBeGreaterThan(0);
    expect(analysis.stills.length).toBe(6);
    expect((await stat(join(work, analysis.id, `${analysis.id}.json`))).isFile()).toBe(true);
    const plan = EditPlanSchema.parse({
      version: 1,
      source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
      canvases: ['9:16'],
      cuts: analysis.suggestedCuts,
      style: { id: 'billboard', slots: {} },
    });
    expect(checkPlanAgainstAnalysis(plan, analysis)).toEqual([]);
    const fillers = analysis.transcript.words.filter((word) => word.filler).length;
    process.stdout.write(
      `${entry.id}: ${String(seconds)} s, ${analysis.transcript.model}, ${analysis.transcript.language}, ` +
        `${String(analysis.transcript.words.length)} words, ${String(fillers)} fillers, ` +
        `${String(analysis.speech.length)} speech ranges, ${String(analysis.suggestedCuts.length)} cuts ` +
        `(${analysis.suggestedCuts.map((cut) => cut.reason).join(',')}), isVfr ${String(analysis.media.isVfr)}\n`,
    );
  });
});
