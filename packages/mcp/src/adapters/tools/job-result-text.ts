import { formatBytes } from '@reelsmith/platform';
import type { PlanIssue } from '@reelsmith/schema';
import { formatIssues } from '../../domain/format-issues.js';
import { hookRenderLook } from '../../domain/hook-look.js';
import type { JobKind, JobResult, ReelOutput } from '../../domain/job.js';
import { reviewRenderLook } from '../../domain/review-look.js';

/**
 * Everything the agent should hear about a finished job: every rendered canvas, the analysis
 * or style profile id, and the warnings that did not stop it (render's FACE_TRACK_MISSING,
 * VISUAL_*, encode's SFX_* and MASK_*, analyze's missing models), each with its hint.
 */
export function resultLines(result: JobResult, kind?: JobKind): string[] {
  const lines: string[] = [];
  const outputs = result.outputs ?? [];
  if (outputs.length > 1) {
    lines.push(...outputs.map((out) => `output ${out.canvas}: ${out.outputPath}`));
  } else if (result.outputPath !== undefined) {
    lines.push(`output: ${result.outputPath}`);
  }
  lines.push(...newFileLines(outputs), ...shareLines(outputs));
  if (result.coverPath !== undefined) lines.push(`cover: ${result.coverPath}`);
  const warnings = jobWarnings(result);
  if (warnings.length > 0) {
    lines.push(`warnings: ${formatIssues(warnings)}`);
  }
  lines.push(...nextLines(result, outputs.length, kind));
  return lines;
}

/** A re-render is a new numbered file; say so, so the agent does not check the stale one. */
function newFileLines(outputs: readonly ReelOutput[]): string[] {
  return outputs.flatMap((out) =>
    out.previousPath === undefined
      ? []
      : [
          `new file: ${out.outputPath} (the earlier render ${out.previousPath} still exists, unchanged; check and share the new file)`,
        ],
  );
}

/** Where the under-28 MB file of each canvas is: the reel itself or its share copy. */
function shareLines(outputs: readonly ReelOutput[]): string[] {
  return outputs.flatMap((out) => {
    if (out.shareOutputPath === undefined) return [];
    const which = outputs.length > 1 ? ` ${out.canvas}` : '';
    return out.shareOutputPath === out.outputPath
      ? [`share${which}: the reel itself is under 28 MB, share it as is`]
      : [`share copy${which} (under 28 MB, for chat apps and mail): ${out.shareOutputPath}`];
  });
}

function nextLines(result: JobResult, canvases: number, kind: JobKind | undefined): string[] {
  if (result.outputPath !== undefined) {
    const which = canvases > 1 ? ' (pass canvas to see the other shapes)' : '';
    return [
      'optional: for YouTube or LinkedIn subtitles, call export_subtitles with this jobId.',
      ...hookRenderLook(result.report),
      ...reviewRenderLook(result.report),
      `next: call look with this jobId to check the reel${which}.`,
    ];
  }
  const clipKind = clipJobLines(result, kind);
  if (clipKind !== undefined) return clipKind;
  if (result.analysisId !== undefined) {
    const again =
      kind === 'story'
        ? 'call story again with the same arguments to get the words and starter plan'
        : 'call analyze again with the same clipPath to get the transcript';
    return [`analysisId: ${result.analysisId}`, `next: ${again} (instant now).`];
  }
  if (result.profileId !== undefined) {
    return [
      `profileId: ${result.profileId}`,
      'next: call clone_style again with the same files to read the profile (instant now).',
    ];
  }
  return result.installed === undefined ? [] : installedLines(result.installed, result);
}

/** The clip finder's jobs: the shot scan, and a long source's clip cut out for clip_to_plan. */
function clipJobLines(result: JobResult, kind: JobKind | undefined): string[] | undefined {
  if (kind === 'shots') {
    return ['next: call find_clips again with the same arguments (instant now).'];
  }
  if (kind !== 'cut') return undefined;
  return [
    `clip cut: ${result.cut?.path ?? ''}, analysisId ${result.analysisId ?? ''}`,
    'next: call clip_to_plan again with the same arguments (instant now).',
  ];
}

function installedLines(ids: readonly string[], result: JobResult): string[] {
  const bytes = formatBytes(result.downloadedBytes ?? 0);
  return [
    `installed: ${ids.join(', ')} (${bytes} downloaded, sha256-checked)`,
    'next: carry on with plan_edit or render; these assets are ready.',
  ];
}

export function resultFields(result: JobResult): Record<string, unknown> {
  const warnings = jobWarnings(result);
  return {
    ...(result.outputPath === undefined ? {} : { outputPath: result.outputPath }),
    ...(result.shareOutputPath === undefined ? {} : { shareOutputPath: result.shareOutputPath }),
    ...(result.outputs === undefined
      ? {}
      : {
          outputs: result.outputs.map((out) => ({
            canvas: out.canvas,
            outputPath: out.outputPath,
            ...(out.shareOutputPath === undefined ? {} : { shareOutputPath: out.shareOutputPath }),
            ...(out.previousPath === undefined ? {} : { previousPath: out.previousPath }),
          })),
        }),
    ...(result.analysisId === undefined ? {} : { analysisId: result.analysisId }),
    ...(result.profileId === undefined ? {} : { profileId: result.profileId }),
    ...(result.installed === undefined ? {} : { installed: result.installed }),
    ...clipFields(result),
    ...(warnings.length === 0 ? {} : { warnings }),
  };
}

function clipFields(result: JobResult): Record<string, unknown> {
  return {
    ...(result.shotCount === undefined ? {} : { shotCount: result.shotCount }),
    ...(result.coverPath === undefined ? {} : { coverPath: result.coverPath }),
    ...(result.cut === undefined ? {} : { cut: result.cut }),
  };
}

/** The job's own warnings plus every canvas's report warnings, each said once. */
export function jobWarnings(result: JobResult): PlanIssue[] {
  const reports = result.outputs?.map((out) => out.report) ?? [];
  const fromReports = (reports.length > 0 ? reports : [result.report])
    .flatMap((report): readonly PlanIssue[] => (report?.issues ?? []) as readonly PlanIssue[])
    .filter((issue) => issue.severity === 'warning');
  const seen = new Set<string>();
  return [...(result.warnings ?? []), ...fromReports].filter((issue) => {
    const key = `${issue.code} ${issue.path} ${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
