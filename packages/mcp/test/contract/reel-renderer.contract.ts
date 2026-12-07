import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RenderReportSchema, type Analysis, type EditPlan } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
import type { ReelRenderer } from '../../src/ports/reel-renderer.port.js';

export interface ReelRendererSubject {
  readonly renderer: ReelRenderer;
  /** A plan this renderer can render (its style exists), and its analysis. */
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** An empty folder for outputs. */
  readonly outDir: string;
}

async function renders(s: ReelRendererSubject): Promise<void> {
  const outPath = join(s.outDir, 'ok.mp4');
  const stages = new Set<string>();
  const result = await s.renderer.render({
    plan: s.plan,
    analysis: s.analysis,
    outPath,
    onProgress: (p) => stages.add(p.stage),
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  const report = RenderReportSchema.parse(result.value);
  expect(report.outputPath).toBe(outPath);
  expect(existsSync(outPath)).toBe(true);
  expect(existsSync(`${outPath}.part`)).toBe(false);
  expect(report.durationMs).toBeGreaterThan(0);
  expect(report.captionEvents.length).toBeGreaterThan(0);
  expect(stages.has('render')).toBe(true);
}

async function otherCanvas(s: ReelRendererSubject): Promise<void> {
  const outPath = join(s.outDir, 'wide.mp4');
  const plan = { ...s.plan, canvases: [...s.plan.canvases, '16:9' as const] };
  const result = await s.renderer.render({ plan, analysis: s.analysis, outPath, canvas: '16:9' });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  expect(result.value.outputPath).toBe(outPath);
  expect(existsSync(outPath)).toBe(true);
}

async function clipMissing(s: ReelRendererSubject): Promise<void> {
  const outPath = join(s.outDir, 'gone.mp4');
  const media = { ...s.analysis.media, path: join(s.outDir, 'no-such-clip.mov') };
  const result = await s.renderer.render({
    plan: s.plan,
    analysis: { ...s.analysis, media },
    outPath,
  });
  expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
  expect(existsSync(outPath)).toBe(false);
}

async function styleUnknown(s: ReelRendererSubject): Promise<void> {
  const outPath = join(s.outDir, 'style.mp4');
  const plan = { ...s.plan, style: { id: 'no-such-style', slots: {} } };
  const result = await s.renderer.render({ plan, analysis: s.analysis, outPath });
  expect(!result.ok && result.error.code).toBe('STYLE_UNKNOWN');
  expect(existsSync(outPath)).toBe(false);
}

async function cancelled(s: ReelRendererSubject): Promise<void> {
  const outPath = join(s.outDir, 'cancel.mp4');
  const controller = new AbortController();
  const result = await s.renderer.render({
    plan: s.plan,
    analysis: s.analysis,
    outPath,
    signal: controller.signal,
    onProgress: (p) => {
      if (p.stage === 'render') controller.abort();
    },
  });
  expect(!result.ok && result.error.code).toBe('ABORTED');
  expect(existsSync(outPath)).toBe(false);
}

/** What every ReelRenderer (fake or real) must do; the render worker relies on exactly this. */
export function reelRendererContract(
  name: string,
  setup: () => Promise<ReelRendererSubject>,
): void {
  describe(`ReelRenderer contract: ${name}`, () => {
    let s: ReelRendererSubject;
    // The real set-up analyses a clip; on a loaded machine that takes far longer than 10 s.
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);
    it('renders the plan to outPath and reports caption events', () => renders(s));
    it('renders another canvas the plan lists', () => otherCanvas(s));
    it('a missing clip returns CLIP_NOT_FOUND and writes nothing', () => clipMissing(s));
    it('an unknown style returns STYLE_UNKNOWN and writes nothing', () => styleUnknown(s));
    it('a render cancelled mid-way returns ABORTED and leaves no finished file', () =>
      cancelled(s));
  });
}
