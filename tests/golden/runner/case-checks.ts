// Every golden check for one finished reel: the smoke checks, plus comparisons with the approved
// reference, caption timing against hand labels, cut padding and a note on how it was analysed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline, RenderReportSchema, type RenderReport } from '@reelsmith/schema';
import { checkCaptionDrift } from '../harness/checks/caption-drift.js';
import { checkCaptionTiming, labelsToOutput } from '../harness/checks/caption-timing.js';
import { round, skipped, verdict, type CheckResult } from '../harness/checks/check-result.js';
import { checkCutPadding, measureCutPadding } from '../harness/checks/cut-padding.js';
import { checkHook } from '../harness/checks/hook.js';
import { parseAudacityLabels } from '../harness/checks/labels.js';
import { checkFrameCounts, checkSsim } from '../harness/checks/ssim.js';
import type { Reel } from '../../smoke/flow.js';
import { runSmokeChecks } from '../../smoke/smoke-checks.js';
import { frameCount, ssimFrames } from './measure.js';

export interface CaseCheckInput {
  readonly reel: Reel;
  /** expected/<clip>.<style>/; may not exist yet. */
  readonly expectedCase: string;
  /** clips/<clip>/labels.txt; may not exist. */
  readonly labelsPath: string;
  readonly pinned: boolean;
}

export async function ssimCheck(actual: string, expected: string): Promise<CheckResult> {
  if (!existsSync(expected)) return skipped('ssim', 'no reference');
  const [mine, theirs] = [await frameCount(actual), await frameCount(expected)];
  if (!mine.ok) return verdict('ssim', { pass: false, detail: mine.error });
  if (!theirs.ok) return verdict('ssim', { pass: false, detail: theirs.error });
  const counts = checkFrameCounts({ actual: mine.value, expected: theirs.value });
  if (counts !== undefined) return counts;
  const frames = await ssimFrames({ actual, expected });
  return frames.ok
    ? checkSsim(frames.value)
    : verdict('ssim', { pass: false, detail: frames.error });
}

function readReport(file: string): RenderReport | undefined {
  if (!existsSync(file)) return undefined;
  const parsed = RenderReportSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  return parsed.success ? parsed.data : undefined;
}

function captionTiming(reel: Reel, labelsPath: string): CheckResult {
  if (!existsSync(labelsPath)) return skipped('caption-timing', 'no labels.txt for this clip');
  const labels = parseAudacityLabels(readFileSync(labelsPath, 'utf8'));
  if (!labels.ok) return verdict('caption-timing', { pass: false, detail: labels.error });
  const output = labelsToOutput(labels.value, buildTimeline(reel.plan, reel.analysis));
  return checkCaptionTiming(output, reel.report?.captionEvents ?? []);
}

function captionDrift(reel: Reel, expectedCase: string): CheckResult {
  const expected = readReport(join(expectedCase, 'report.json'));
  const rate = reel.report?.frameRate ?? { num: 30, den: 1 };
  return checkCaptionDrift({
    actual: reel.report?.captionEvents ?? [],
    expected: expected?.captionEvents,
    fps: rate.num / rate.den,
  });
}

function cutPadding(reel: Reel): CheckResult {
  const { words } = reel.analysis.transcript;
  const durationMs = reel.analysis.media.durationMs;
  return checkCutPadding(measureCutPadding({ cuts: reel.plan.cuts, words, durationMs }));
}

/** How the clip was analysed; a missing person mask means text-behind was not tested. */
function analysisNote(reel: Reel, pinned: boolean): CheckResult {
  const how = pinned ? 'pinned (approved analysis)' : 'fresh analyze';
  const { person } = reel.analysis.masks;
  if (person === 'ready')
    return verdict('analysis', { pass: true, detail: `${how}; person mask ready` });
  return skipped(
    'analysis',
    `${how}; masks-unavailable: person mask is "${person}", so text-behind is not tested (Vision helper missing?)`,
  );
}

/** The render's own stage times, for the speed record (never fails the run). */
function speed(reel: Reel): CheckResult[] {
  const stageMs = reel.report?.stageMs ?? {};
  const stages = Object.entries(stageMs);
  if (stages.length === 0) return [];
  const detail = stages.map(([stage, ms]) => `${stage} ${String(round(ms / 1000, 1))} s`);
  return [verdict('speed', { pass: true, detail: detail.join(' · '), metrics: stageMs })];
}

function hook(reel: Reel): CheckResult[] {
  if (reel.report === undefined) return [];
  const rate = reel.report.frameRate;
  return checkHook({ plan: reel.plan, report: reel.report, frameMs: (1000 * rate.den) / rate.num });
}

export async function caseChecks(input: CaseCheckInput): Promise<CheckResult[]> {
  const { reel, expectedCase } = input;
  return [
    analysisNote(reel, input.pinned),
    ...(await runSmokeChecks(reel)),
    await ssimCheck(reel.outputPath, join(expectedCase, 'reel.mp4')),
    captionDrift(reel, expectedCase),
    captionTiming(reel, input.labelsPath),
    cutPadding(reel),
    ...hook(reel),
    ...speed(reel),
  ];
}
