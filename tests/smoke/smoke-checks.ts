// The golden quality checks, run on the smoke's finished reel.
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { buildTimeline, type Analysis, type EditPlan, type RenderReport } from '@reelsmith/schema';
import { verdict, type CheckResult } from '../golden/harness/checks/check-result.js';
import { checkNoClippedWords } from '../golden/harness/checks/clipped-words.js';
import {
  checkDurations,
  parseProbeDurations,
  probeDurationArgs,
} from '../golden/harness/checks/duration.js';
import {
  checkLoudness,
  ebur128Args,
  parseEbur128Summary,
} from '../golden/harness/checks/loudness.js';
import { runTool } from '../golden/harness/run-tool.js';

export interface SmokeOutput {
  readonly outputPath: string;
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly report: RenderReport | undefined;
}

const BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];

export function bin(name: string): string {
  const dirs = [...(process.env['PATH'] ?? '').split(delimiter), ...BIN_DIRS].filter(Boolean);
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  return dirs.map((dir) => join(dir, file)).find((path) => existsSync(path)) ?? name;
}

async function loudness(outputPath: string): Promise<CheckResult> {
  const run = await runTool({ bin: bin('ffmpeg'), args: ebur128Args(outputPath) });
  if (!run.ok) return verdict('loudness', { pass: false, detail: run.error });
  const summary = parseEbur128Summary(run.value.stderr);
  return summary.ok
    ? checkLoudness(summary.value)
    : verdict('loudness', { pass: false, detail: summary.error });
}

async function duration(out: SmokeOutput): Promise<CheckResult> {
  const run = await runTool({ bin: bin('ffprobe'), args: probeDurationArgs(out.outputPath) });
  if (!run.ok) return verdict('duration', { pass: false, detail: run.error });
  const streams = parseProbeDurations(run.value.stdout);
  if (!streams.ok) return verdict('duration', { pass: false, detail: streams.error });
  const rate = out.report?.frameRate ?? out.analysis.media.frameRate ?? { num: 30, den: 1 };
  const expectedMs = buildTimeline(out.plan, out.analysis).durationMs;
  return checkDurations({ streams: streams.value, expectedMs, fps: rate.num / rate.den });
}

async function frameSize(outputPath: string): Promise<CheckResult> {
  const args = ['-v', 'error', '-select_streams', 'v:0'];
  args.push('-show_entries', 'stream=width,height', '-of', 'csv=p=0', outputPath);
  const run = await runTool({ bin: bin('ffprobe'), args });
  const size = run.ok ? run.value.stdout.trim() : 'unknown';
  return verdict('size', { pass: size === '1080,1920', detail: `video is ${size}` });
}

function captionEvents(report: RenderReport | undefined): CheckResult {
  const count = report?.captionEvents.length ?? 0;
  return verdict('caption-events', {
    pass: count > 0,
    detail: `${String(count)} caption events in the render report`,
    metrics: { captionEvents: count },
  });
}

/** Loudness −14 ±1 LUFS and ≤ −1 dBTP, duration within a frame, 1080×1920, no clipped words, captions. */
export async function runSmokeChecks(out: SmokeOutput): Promise<CheckResult[]> {
  return [
    await loudness(out.outputPath),
    await duration(out),
    await frameSize(out.outputPath),
    checkNoClippedWords(out.plan, out.analysis),
    captionEvents(out.report),
  ];
}
