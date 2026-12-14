import { formatBytes } from '@reelsmith/platform';
import type { PlanIssue } from '@reelsmith/schema';
import { formatIssues } from '../../domain/format-issues.js';
import { hookRenderLook } from '../../domain/hook-look.js';
import type {
  DownloadJobResult,
  JobKind,
  JobResult,
  ProjectFilesResult,
  ReelOutput,
} from '../../domain/job.js';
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
  lines.push(...newFileLines(outputs), ...shareLines(outputs), ...voiceLines(result.voice));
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

/** What the render did to the voice, so the agent can tell the user. */
function voiceLines(voice: JobResult['voice']): string[] {
  if (voice === undefined) return [];
  const lines = voice.enhance === undefined ? [] : [`voice: cleaned up (${voice.enhance})`];
  const censor = voice.censor;
  if (censor !== undefined) {
    const words = censor.words.map((w) => `${String(w.word)} "${w.text}"`).join(', ');
    const count = censor.words.length;
    lines.push(
      `censored (${censor.mode}, captions masked): ${String(count)} word${count === 1 ? '' : 's'}: ${words}`,
    );
  }
  return lines;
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
      'optional: to finish the edit in Final Cut Pro, DaVinci Resolve or Premiere Pro, call export_project with this jobId.',
      ...hookRenderLook(result.report),
      ...reviewRenderLook(result.report),
      `next: call look with this jobId to check the reel${which}.`,
    ];
  }
  if (result.download !== undefined) return downloadLines(result.download);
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
  if (result.project !== undefined) return projectLines(result.project);
  return result.installed === undefined ? [] : installedLines(result.installed, result);
}

/** download: where the video is saved, then the way into analyze (and find_clips when long). */
export function downloadLines(saved: DownloadJobResult): string[] {
  const seconds = Math.round(saved.durationMs / 1000);
  const long = seconds > 180 ? ', then find_clips' : '';
  return [
    `saved: ${saved.path}`,
    `title: ${saved.title} (${saved.channel}), ${String(seconds)} s`,
    `next: analyze {clipPath: ${JSON.stringify(saved.path)}}${long}`,
  ];
}

/** export: every file written, then how to open them in each editor. */
function projectLines(project: ProjectFilesResult): string[] {
  return [
    `fcpxml: ${project.fcpxmlPath} (Final Cut Pro 10.6+, DaVinci Resolve 18+)`,
    `premiere xml: ${project.xmemlPath} (Premiere Pro; Resolve reads it too)`,
    ...(project.overlayPath === undefined
      ? []
      : [`overlay: ${project.overlayPath} (ProRes 4444 with alpha, on track 2 of both timelines)`]),
    ...(project.subtitlePath === undefined ? [] : [`subtitles: ${project.subtitlePath}`]),
    'next: tell the user to keep these files beside the reel and the original clip, then: Final Cut Pro File → Import → XML; Resolve File → Import → Timeline; Premiere File → Import. The cut is on track 1 (re-cut freely), our captions and graphics are the overlay on track 2.',
  ];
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

/** Fields of the later job kinds: project export, find_clips, clip covers and cuts. */
function laterFields(result: JobResult): Record<string, unknown> {
  return {
    ...(result.project === undefined ? {} : { project: result.project }),
    ...(result.shotCount === undefined ? {} : { shotCount: result.shotCount }),
    ...(result.coverPath === undefined ? {} : { coverPath: result.coverPath }),
    ...(result.cut === undefined ? {} : { cut: result.cut }),
    ...(result.download === undefined ? {} : { download: result.download }),
  };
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
    ...(result.voice === undefined ? {} : { voice: result.voice }),
    ...(result.profileId === undefined ? {} : { profileId: result.profileId }),
    ...(result.installed === undefined ? {} : { installed: result.installed }),
    ...laterFields(result),
    ...(warnings.length === 0 ? {} : { warnings }),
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
