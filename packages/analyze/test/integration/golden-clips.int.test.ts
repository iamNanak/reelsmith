// C1-14 golden run: every clip in tests/golden/clips goes through the real analyzer (whisper,
// VAD, stills and Apple Vision masks) and must give a schema-valid Analysis. Clips that are not
// downloaded are skipped; masks are expected 'ready' only when the helper is present.
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AnalysisSchema } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeAnalyzeDeps } from '../../src/adapters/node-deps.adapter.js';
import { createAnalyzer } from '../../src/application/analyze-clip.js';
import { personMaskPath } from '../../src/domain/media-info.js';
import { bin, model, modelsDir, visionHelper } from './env.js';
import { makeClip } from './fake-helpers.js';

const clipsDir = resolve(import.meta.dirname, '../../../../tests/golden/clips');
const goldenClips = (existsSync(clipsDir) ? readdirSync(clipsDir, { withFileTypes: true }) : [])
  .filter((entry) => entry.isDirectory())
  .map(({ name: id }) => {
    const file = readdirSync(join(clipsDir, id)).find((name) => name.startsWith('clip.'));
    return { id, path: file === undefined ? undefined : join(clipsDir, id, file) };
  })
  .filter((entry): entry is { id: string; path: string } => entry.path !== undefined);
const ready =
  Object.values(bin).every((path) => path !== undefined) &&
  model('ggml-small.bin') !== undefined &&
  model('ggml-silero-v6.2.0.bin') !== undefined &&
  goldenClips.length > 0;

let work = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-golden-'));
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe.skipIf(!ready)('C1-14: every golden clip gives a valid Analysis', () => {
  it.each(goldenClips)(
    '$id',
    async (entry) => {
      const warnings: string[] = [];
      const analyzer = createAnalyzer(await createNodeAnalyzeDeps({ modelDirs: [modelsDir] }));
      const started = Date.now();
      const result = await analyzer.analyzeClip({
        path: entry.path,
        workDir: work,
        onWarning: (warning) => warnings.push(`${warning.code}: ${warning.message}`),
      });
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
      const analysis = AnalysisSchema.parse(result.value);
      const expected = visionHelper === undefined ? 'unavailable' : 'ready';
      expect(analysis.masks.person, warnings.join('; ')).toBe(expected);
      const mask = personMaskPath(analysis, work);
      expect(mask === undefined || existsSync(mask)).toBe(true);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      process.stdout.write(
        `${entry.id}: ${String(analysis.media.durationMs / 1000)} s, masks ${analysis.masks.person}, ${seconds} s\n`,
      );
    },
    600_000,
  );

  it('rejects an audio-only file with CLIP_NO_VIDEO', async () => {
    const path = makeClip({
      ffmpeg: bin.ffmpeg ?? 'ffmpeg',
      path: join(work, 'voice.m4a'),
      seconds: 3,
      size: '2x2',
      videoless: true,
    });
    const analyzer = createAnalyzer(await createNodeAnalyzeDeps({ modelDirs: [modelsDir] }));
    const result = await analyzer.analyzeClip({ path, workDir: work });
    expect(!result.ok && result.error.code).toBe('CLIP_NO_VIDEO');
  });
});
