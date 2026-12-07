import { AnalysisSchema } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
import type { ClipAnalyzer } from '../../src/ports/clip-analyzer.port.js';

export interface ClipAnalyzerSubject {
  readonly analyzer: ClipAnalyzer;
  /** A clip this analyzer can analyse. */
  readonly clipPath: string;
  readonly workDir: string;
}

async function cancelled(s: ClipAnalyzerSubject): Promise<void> {
  const controller = new AbortController();
  controller.abort();
  const result = await s.analyzer.analyze({
    path: s.clipPath,
    workDir: s.workDir,
    signal: controller.signal,
  });
  expect(!result.ok && result.error.code).toBe('ABORTED');
}

async function clipMissing(s: ClipAnalyzerSubject): Promise<void> {
  const result = await s.analyzer.analyze({
    path: `${s.workDir}/no-such-clip.mov`,
    workDir: s.workDir,
  });
  expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
}

async function analyses(s: ClipAnalyzerSubject): Promise<void> {
  const stages: string[] = [];
  const first = await s.analyzer.analyze({
    path: s.clipPath,
    workDir: s.workDir,
    onProgress: (p) => stages.push(p.stage),
  });
  if (!first.ok) throw new Error(`${first.error.code}: ${first.error.message}`);
  const analysis = AnalysisSchema.parse(first.value);
  expect(analysis.media.path).toBe(s.clipPath);
  expect(analysis.transcript.words.length).toBeGreaterThan(0);
  expect(analysis.media.frameRate).toBeDefined();
  expect(stages.length).toBeGreaterThan(0);
  const second = await s.analyzer.analyze({ path: s.clipPath, workDir: s.workDir });
  expect(second.ok && second.value.id).toBe(analysis.id);
}

/** What every ClipAnalyzer (fake or real) must do; the tools rely on exactly this. */
export function clipAnalyzerContract(
  name: string,
  setup: () => Promise<ClipAnalyzerSubject>,
): void {
  describe(`ClipAnalyzer contract: ${name}`, () => {
    let s: ClipAnalyzerSubject;
    // The real set-up analyses a clip; on a loaded machine that takes far longer than 10 s.
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);
    it('a cancelled analysis returns ABORTED', () => cancelled(s));
    it('a missing clip returns CLIP_NOT_FOUND', () => clipMissing(s));
    it('returns a schema-valid analysis of that clip, with progress, and the same id twice', () =>
      analyses(s));
  });
}
