import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline, type Analysis, type EditPlan } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
import { draftFrames } from '../../src/domain/draft-window.js';
import type { DraftRenderer } from '../../src/ports/draft-renderer.port.js';

export interface DraftRendererSubject {
  readonly renderer: DraftRenderer;
  /** A plan this renderer can draw (its style exists), and its analysis. */
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** An empty folder for outputs. */
  readonly dir: string;
}

async function video(s: DraftRendererSubject): Promise<void> {
  const outPath = join(s.dir, 'window.mp4');
  const endMs = Math.min(2_000, buildTimeline(s.plan, s.analysis).durationMs);
  const result = await s.renderer.video({
    plan: s.plan,
    analysis: s.analysis,
    startMs: 0,
    endMs,
    stride: 2,
    scale: 0.25,
    outPath,
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  const draft = result.value;
  expect(draft.firstFrame).toBe(0);
  // Stride 2 halves the source rate; the window's frames are draftFrames over that grid.
  const rate = { num: draft.fps.num * 2, den: draft.fps.den };
  const window = { frameCount: 10 ** 9, rate, startMs: 0, endMs: draft.endMs, stride: 2 } as const;
  const planned = draftFrames(window);
  expect(planned.ok && planned.value.indices.length).toBe(draft.frameCount);
  expect(draft.frameCount).toBeGreaterThan(0);
  expect(draft.startMs).toBe(0);
  expect(draft.endMs).toBeLessThanOrEqual(endMs);
  expect(draft.mime).toContain('video/mp4');
  expect(existsSync(outPath)).toBe(true);
  expect(existsSync(`${outPath}.part`)).toBe(false);
}

async function outOfRange(s: DraftRendererSubject): Promise<void> {
  const outPath = join(s.dir, 'beyond.mp4');
  const startMs = buildTimeline(s.plan, s.analysis).durationMs + 1_000;
  const result = await s.renderer.video({
    plan: s.plan,
    analysis: s.analysis,
    startMs,
    endMs: startMs + 2_000,
    stride: 1,
    scale: 0.25,
    outPath,
  });
  expect(!result.ok && result.error.code).toBe('DRAFT_OUT_OF_RANGE');
  expect(existsSync(outPath)).toBe(false);
  expect(existsSync(`${outPath}.part`)).toBe(false);
}

async function aborted(s: DraftRendererSubject): Promise<void> {
  const outPath = join(s.dir, 'cancel.mp4');
  const controller = new AbortController();
  controller.abort();
  const result = await s.renderer.video({
    plan: s.plan,
    analysis: s.analysis,
    startMs: 0,
    endMs: 1_000,
    stride: 1,
    scale: 0.25,
    outPath,
    signal: controller.signal,
  });
  expect(!result.ok && result.error.code).toBe('ABORTED');
  expect(existsSync(outPath)).toBe(false);
  expect(existsSync(`${outPath}.part`)).toBe(false);
}

async function audio(s: DraftRendererSubject): Promise<void> {
  const outPath = join(s.dir, 'master.m4a');
  const result = await s.renderer.audio({ plan: s.plan, analysis: s.analysis, outPath });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  expect(result.value.mime).toBe('audio/mp4; codecs="mp4a.40.2"');
  expect(result.value.primingSec).toBeGreaterThanOrEqual(0);
  expect(existsSync(outPath)).toBe(true);
  expect(existsSync(`${outPath}.part`)).toBe(false);
}

/** What every DraftRenderer (fake or real) must do; the draft service relies on exactly this. */
export function draftRendererContract(
  label: string,
  make: () => Promise<DraftRendererSubject>,
): void {
  describe(`DraftRenderer contract: ${label}`, () => {
    let s: DraftRendererSubject;
    beforeAll(async () => {
      s = await make();
    }, SETUP_TIMEOUT_MS);
    it('video writes outPath and reports frames from draftFrames', () => video(s));
    it('start beyond the reel is DRAFT_OUT_OF_RANGE and writes nothing', () => outOfRange(s));
    it('an aborted signal is ABORTED and leaves no file', () => aborted(s));
    it('audio writes outPath with mime audio/mp4; codecs="mp4a.40.2"', () => audio(s));
  });
}
