import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MAX_CLIP_MS } from '@reelsmith/analyze';
import type { Analysis, PlanIssue } from '@reelsmith/schema';
import { z } from 'zod';
import { submitAnalyze } from '../../application/analyze-clip.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { cutNoteLines } from '../../domain/cut-note-lines.js';
import { formatTranscript } from '../../domain/format-transcript.js';
import { hintLines, transcriptHints } from '../../domain/hint-lines.js';
import { stillContent } from './stills.js';
import { allGuideLines } from './style-guides.js';
import { describeJob, errorResult, textResult, waitForJob, type ToolExtra } from './tool-kit.js';

const STILL_SIZE_PX = 512;
const MAX_STILLS = 6;

const DESCRIPTION = `Analyse a video clip (a YouTube link? call download_video first and pass its path): transcript with word timings, filler words, suggested cuts, stills, person-mask and face-track status. Call this first.
Returns analysisId (put it in the plan's source.analysisId), a compact numbered transcript ("[0.4s] 0:Nobody 1:tells 2:~um": the number is the word index used for anchors, ~ marks a filler), suggested cuts and up to 6 stills.
Long transcripts come in pages; pass transcriptPage to read more. Videos up to 3 hours are accepted (podcasts, webinars, streams); over 3 minutes, pass language when you know it (faster model) and go on with find_clips. If the analysis takes longer than the wait budget you get a jobId: poll job_status, then call analyze again with the same clipPath (instant once done).`;

export function registerAnalyzeTool(server: McpServer, services: Services): void {
  server.registerTool(
    'analyze',
    {
      title: 'Analyse a clip',
      description: DESCRIPTION,
      inputSchema: {
        clipPath: z
          .string()
          .min(1)
          .describe(
            'Absolute path to the clip, e.g. /Users/me/Desktop/take1.mov or ~/Desktop/take1.mov',
          ),
        language: z
          .string()
          .min(2)
          .optional()
          .describe('Spoken language as a BCP-47 tag ("en", "hi"); detected when omitted'),
        transcriptPage: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('Transcript page to return (1-based)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args, extra) => analyzeTool(services, { ...args, extra }),
  );
}

async function analyzeTool(
  services: Services,
  req: {
    clipPath: string;
    language?: string | undefined;
    transcriptPage?: number | undefined;
    extra: ToolExtra;
  },
): Promise<CallToolResult> {
  const submitted = await submitAnalyze(services, req);
  if (!submitted.ok) {
    return errorResult(submitted.error);
  }
  const job = await waitForJob({
    services,
    job: submitted.value,
    extra: req.extra,
    waitMs: services.config.waitMs,
  });
  const analysisId = job.result?.analysisId;
  if (job.state !== 'succeeded' || analysisId === undefined) {
    return describeJob(services, job);
  }
  return analysisSummary(services, {
    analysisId,
    page: req.transcriptPage ?? 1,
    warnings: job.result?.warnings ?? [],
  });
}

/** The analysis an agent needs to write a plan, sized for its context window. */
async function analysisSummary(
  services: Services,
  req: { analysisId: string; page: number; warnings: readonly PlanIssue[] },
): Promise<CallToolResult> {
  const stored = await services.work.loadAnalysis(req.analysisId);
  if (!stored.ok) {
    return errorResult(stored.error);
  }
  const { analysis } = stored.value;
  const transcript = formatTranscript(analysis.transcript.words, req.page);
  const stills = await stillsFor(services, analysis);
  const lines = [
    ...headerLines(analysis),
    ...(req.warnings.length === 0 ? [] : [`warnings: ${formatIssues(req.warnings)}`]),
    ...cutLines(analysis),
    ...cutNoteLines(req.page === 1 ? await services.work.loadCutNotes(analysis.id) : undefined),
    transcriptHeading(transcript),
    transcript.text,
  ];
  if (transcript.page < transcript.pageCount) {
    lines.push(`(more: call analyze again with transcriptPage: ${String(transcript.page + 1)})`);
  }
  // Hints and guides go with page 1 only, so paging through a long transcript does not repeat them.
  if (transcript.page === 1) {
    lines.push(...hintLines(transcriptHints(analysis.transcript.words)));
    lines.push(...(await allGuideLines(services)));
  }
  const structured = {
    analysisId: analysis.id,
    clipPath: analysis.media.path,
    durationMs: analysis.media.durationMs,
    personMask: analysis.masks.person,
    faceTrack: analysis.faces ?? 'none',
    ...(req.warnings.length === 0 ? {} : { warnings: req.warnings }),
    transcriptPage: transcript.page,
    transcriptPages: transcript.pageCount,
  };
  return textResult([...lines, ...stills.notes].join('\n'), structured, stills.content);
}

function headerLines(analysis: Analysis): string[] {
  const { media, transcript } = analysis;
  return [
    `analysisId: ${analysis.id}`,
    `clip: ${media.path}`,
    `duration: ${(media.durationMs / 1000).toFixed(1)}s · ${String(media.width)}×${String(media.height)} · ${String(media.fps)} fps · language ${transcript.language}`,
    `person mask: ${analysis.masks.person}`,
    `face track: ${analysis.faces ?? 'none'}${analysis.faces === 'ready' ? '' : ' (camera moves aimed at the face use the frame centre)'}`,
    ...longSourceLines(media.durationMs),
  ];
}

/** Over 3 minutes a video is cut into clips first; plan_edit refuses it whole. */
function longSourceLines(durationMs: number): string[] {
  if (durationMs <= MAX_CLIP_MS) return [];
  const minutes = (durationMs / 60_000).toFixed(1);
  return [
    `long video (${minutes} min): a reel takes at most ${String(MAX_CLIP_MS / 60_000)} min. Call find_clips with this analysisId, then clip_to_plan { analysisId, clipId } (it cuts the clip out and makes its person mask and face track); plan_edit refuses the whole video.`,
  ];
}

function cutLines(analysis: Analysis): string[] {
  const cuts = analysis.suggestedCuts.map(
    (cut) =>
      `  ${cut.id} ${(cut.range.startMs / 1000).toFixed(2)}–${(cut.range.endMs / 1000).toFixed(2)}s ${cut.reason} (startMs ${String(cut.range.startMs)}, endMs ${String(cut.range.endMs)})`,
  );
  return [`suggested cuts (${String(cuts.length)}):`, ...cuts];
}

function transcriptHeading(page: { page: number; pageCount: number }): string {
  return `transcript (page ${String(page.page)} of ${String(page.pageCount)}; "i:word", ~ = filler):`;
}

async function stillsFor(
  services: Services,
  analysis: Analysis,
): Promise<ReturnType<typeof stillContent>> {
  const atMs = analysis.stills.slice(0, MAX_STILLS).map((still) => still.atMs);
  if (atMs.length === 0) {
    return { content: [], notes: [] };
  }
  const grabbed = await services.grabber.grab({
    path: analysis.media.path,
    atMs,
    maxSize: STILL_SIZE_PX,
  });
  if (!grabbed.ok) {
    return { content: [], notes: [`stills unavailable: ${grabbed.error.message}`] };
  }
  return stillContent(
    grabbed.value,
    grabbed.value.map((still) => `still at ${(still.atMs / 1000).toFixed(1)}s`),
  );
}
