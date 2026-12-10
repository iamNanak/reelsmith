import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  clipSignals,
  findClips,
  loadFreshAnalysis,
  submitShots,
  type FindClipsRequest,
} from '../../application/find-clips.js';
import type { Services } from '../../application/services.js';
import { CLIP_LENGTHS } from '../../domain/clip-lengths.js';
import { DEFAULT_WEIGHTS, type ViralityWeights } from '../../domain/virality.js';
import type { SceneShot } from '../../ports/shot-scanner.port.js';
import type { StoredAnalysis } from '../../ports/work-store.port.js';
import { clipLines, foundHeader } from './clip-lines.js';
import { describeJob, errorResult, textResult, waitForJob, type ToolExtra } from './tool-kit.js';
import { engineError } from '@reelsmith/schema';

const DESCRIPTION = `Find the best short clips in an analysed long video, like OpusClip: spans of whole sentences (never mid-word) in the chosen length band, ranked by a virality score out of 100 with graded parts, each with a one-line reason: Hook (first 3 s), Flow (fillers, pauses, retakes, full-sentence ending, near-silent spans), Value (numbers, names, how-to, prompt topic), Energy (delivery from the audio: emphasis, a lifted or quiet opening, pace changes, laugh/applause-like bursts), Visual (cuts per minute, face on screen, its size and movement) and Trend (always "—": no honest local signal). A part with no data shows "—" and does not count; a weak part pulls the score down. Clips do not overlap unless allowOverlap.
prompt (optional): what the user asked for ("clips about pricing"); its topic words boost and filter clips. Also finds the clip's shots (hard cuts) and keyframes, saved with the analysis.
Call after analyze. Then: clip_frames to see a clip's keyframes and describe the scenes, the clip_copy prompt for titles, update_clips to save titles, scene notes or your own order, and clip_to_plan to turn a clip into an edit plan for render.
The first call scans the shots: it waits up to about 40 s, otherwise returns a jobId to poll with job_status, then call find_clips again (instant). Calling again with another prompt or length is instant and keeps your notes.`;

const WeightsSchema = z
  .strictObject({
    hook: z.number().min(0).max(1),
    flow: z.number().min(0).max(1),
    value: z.number().min(0).max(1),
    energy: z.number().min(0).max(1).optional(),
    visual: z.number().min(0).max(1).optional(),
  })
  .describe(
    'How much each part counts (default hook 0.3, flow 0.2, value 0.2, energy 0.2, visual 0.1)',
  );

interface FindArgs {
  analysisId: string;
  prompt?: string | undefined;
  length: (typeof CLIP_LENGTHS)[number];
  maxClips: number;
  allowOverlap: boolean;
  weights?: z.infer<typeof WeightsSchema> | undefined;
}

export function registerFindClipsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'find_clips',
    {
      title: 'Find short clips in a long video',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        prompt: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe('What the user wants, in their words ("highlights about pricing")'),
        length: z
          .enum(CLIP_LENGTHS)
          .default('auto')
          .describe('Clip length band; auto favours 20–60 s'),
        maxClips: z.number().int().min(1).max(20).default(10).describe('At most this many clips'),
        allowOverlap: z
          .boolean()
          .default(false)
          .describe('Let clips share moments (never more than half of the shorter one)'),
        weights: WeightsSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args, extra) => findClipsTool(services, args, extra),
  );
}

function weightsOf(given: z.infer<typeof WeightsSchema>): ViralityWeights {
  return {
    hook: given.hook,
    flow: given.flow,
    value: given.value,
    energy: given.energy ?? DEFAULT_WEIGHTS.energy,
    visual: given.visual ?? DEFAULT_WEIGHTS.visual,
    trend: DEFAULT_WEIGHTS.trend,
  };
}

function requestOf(args: FindArgs): FindClipsRequest {
  return {
    analysisId: args.analysisId,
    ...(args.prompt === undefined ? {} : { prompt: args.prompt }),
    length: args.length,
    maxClips: args.maxClips,
    allowOverlap: args.allowOverlap,
    ...(args.weights === undefined ? {} : { weights: weightsOf(args.weights) }),
  };
}

async function findClipsTool(
  services: Services,
  args: FindArgs,
  extra: ToolExtra,
): Promise<CallToolResult> {
  const stored = await loadFreshAnalysis(services, args.analysisId);
  if (!stored.ok) return errorResult(stored.error);
  if (stored.value.analysis.transcript.words.length === 0) return noSpeech();
  const shots = await shotsFor(services, stored.value, extra);
  if (!shots.ok) return shots.reply;
  const req = requestOf(args);
  const at = { stored: stored.value, shots: shots.shots };
  const { signals, notes } = await clipSignals(services, at);
  const found = await findClips(services, { ...at, req, signals });
  const lines = [
    `analysisId: ${args.analysisId}`,
    ...foundHeader(found, args),
    ...found.clips.flatMap((clip, i) => clipLines(clip, i + 1)),
    ...shots.notes,
    ...notes,
    found.clips.length === 0
      ? `next: no span of whole sentences fits ${args.length}; try length "auto" or another band.`
      : "next: call clip_frames { analysisId, clipId } to see and describe each clip's scenes, use the clip_copy prompt for titles, save them with update_clips, then clip_to_plan { analysisId, clipId } → render.",
  ];
  return textResult(lines.join('\n'), {
    analysisId: args.analysisId,
    length: args.length,
    keywords: found.keywords,
    considered: found.considered,
    repeatsSkipped: found.duplicates.length,
    shotCount: found.shots.length,
    clips: found.clips,
  });
}

function noSpeech(): CallToolResult {
  return errorResult(
    engineError(
      'NO_SPEECH',
      'The clip has no transcribed speech to cut clips from.',
      'find_clips needs a spoken clip; use story for a script.',
    ),
  );
}

type ShotsOutcome =
  { ok: true; shots: readonly SceneShot[]; notes: string[] } | { ok: false; reply: CallToolResult };

/** The shot scan as a job (it runs ffmpeg); a failed scan costs only the scenes. */
async function shotsFor(
  services: Services,
  stored: StoredAnalysis,
  extra: ToolExtra,
): Promise<ShotsOutcome> {
  const scanner = services.shotScanner;
  if (scanner === undefined)
    return { ok: true, shots: [], notes: ['scenes: not available here (no shot scanner).'] };
  const submitted = await submitShots(services, stored);
  const job = await waitForJob({ services, job: submitted, extra, waitMs: services.config.waitMs });
  if (job.state === 'failed') {
    const why = job.error === undefined ? '' : ` (${job.error.code}: ${job.error.message})`;
    return {
      ok: true,
      shots: [],
      notes: [`scenes: the shot scan failed${why}; clips are from the words alone.`],
    };
  }
  if (job.state !== 'succeeded') return { ok: false, reply: describeJob(services, job) };
  const { analysis } = stored;
  const scanned = await scanner.scan({
    clipPath: analysis.media.path,
    analysisId: analysis.id,
    durationMs: analysis.media.durationMs,
  });
  if (!scanned.ok) return { ok: true, shots: [], notes: [`scenes: ${scanned.error.message}`] };
  return {
    ok: true,
    shots: scanned.value,
    notes: [
      `shots: ${String(scanned.value.length)} in the whole video (hard cuts found by scene detection).`,
    ],
  };
}
