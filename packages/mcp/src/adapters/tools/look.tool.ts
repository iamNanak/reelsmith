import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  CanvasSchema,
  engineError,
  err,
  ok,
  type Canvas,
  type EngineError,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import type { JobResult } from '../../domain/job.js';
import {
  LOOK_SIZE_PX,
  lookLabel,
  MAX_LOOK_FRAMES,
  pickLookTimes,
  visibleWordAt,
  type LookSize,
} from '../../domain/look.js';
import { resolveUserPath } from '../../domain/resolve-user-path.js';
import { stillContent } from './stills.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Look at a rendered reel: JPEG frames labelled with their time and the caption word on screen.
Pass the jobId of a finished render (or an outputPath plus atMs); for a reel rendered in several canvases, canvas picks which file (default: the plan's first). Without atMs you get 6 frames spread over the reel; atMs takes up to 8 output times in ms. Pass atMs [0] to see the cover frame; the default frames skip it. Each image is at most 400 KB and the reply at most 2.5 MB; use size "small" for more frames.
Two caption sets on screen? The source has burned-in captions — see SOURCE_HAS_CAPTIONS (turn ours off or move them to the top).`;

interface LookArgs {
  jobId?: string | undefined;
  canvas?: Canvas | undefined;
  outputPath?: string | undefined;
  atMs?: number[] | undefined;
  layout: 'sheet' | 'frames';
  size: LookSize;
}

export function registerLookTool(server: McpServer, services: Services): void {
  server.registerTool(
    'look',
    {
      title: 'Look at a rendered reel',
      description: DESCRIPTION,
      inputSchema: {
        jobId: z.string().min(1).optional().describe('jobId of a finished render'),
        canvas: CanvasSchema.optional().describe(
          'Which rendered canvas to look at ("16:9", …); default the plan\'s first',
        ),
        outputPath: z
          .string()
          .min(1)
          .optional()
          .describe('Path of a rendered MP4 (when there is no jobId)'),
        atMs: z
          .array(z.number().min(0))
          .max(MAX_LOOK_FRAMES)
          .optional()
          .describe('Output times in ms (up to 8)'),
        layout: z
          .enum(['sheet', 'frames'])
          .default('frames')
          .describe('frames: one image per time'),
        size: z
          .enum(['small', 'medium', 'large'])
          .default('medium')
          .describe('Longest edge: 256, 512 or 768 px'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => lookTool(services, args),
  );
}

async function lookTool(services: Services, args: LookArgs): Promise<CallToolResult> {
  const target = await findTarget(services, args);
  if (!target.ok) {
    return errorResult(target.error);
  }
  const { path, report } = target.value;
  if (report === undefined && (args.atMs === undefined || args.atMs.length === 0)) {
    return errorResult(
      engineError(
        'LOOK_NEEDS_TIMES',
        'Without a jobId the reel length is unknown.',
        'Pass atMs (output times in ms), or pass the jobId of the render.',
      ),
    );
  }
  const times = pickLookTimes(report?.durationMs ?? Number.MAX_SAFE_INTEGER, args.atMs);
  // A real contact sheet needs image compositing (encode's grabFrames); until then send small frames.
  const size: LookSize = args.layout === 'sheet' ? 'small' : args.size;
  const grabbed = await services.grabber.grab({ path, atMs: times, maxSize: LOOK_SIZE_PX[size] });
  if (!grabbed.ok) {
    return errorResult(grabbed.error);
  }
  const labels = grabbed.value.map((still) =>
    lookLabel(still.atMs, visibleWordAt(report, still.atMs)),
  );
  const { content, notes } = stillContent(grabbed.value, labels);
  const sheetNote =
    args.layout === 'sheet'
      ? ['layout "sheet" is not built yet; sending small separate frames.']
      : [];
  const text = [`reel: ${path}`, `frames: ${labels.join(', ')}`, ...sheetNote, ...notes].join('\n');
  return textResult(text, { outputPath: path, frames: labels }, content);
}

type Target = Result<{ path: string; report?: RenderReport }, EngineError>;

function findTarget(services: Services, args: LookArgs): Promise<Target> {
  if (args.jobId !== undefined) {
    return targetFromJob(services, { jobId: args.jobId, canvas: args.canvas });
  }
  if (args.outputPath === undefined) {
    const error = engineError(
      'LOOK_NEEDS_TARGET',
      'Pass a jobId or an outputPath.',
      'Use the jobId returned by render.',
    );
    return Promise.resolve(err(error));
  }
  return targetFromPath(services, args.outputPath);
}

async function targetFromJob(
  services: Services,
  req: { jobId: string; canvas: Canvas | undefined },
): Promise<Target> {
  const job = await services.queue.get(req.jobId);
  const result = job?.kind === 'render' && job.state === 'succeeded' ? job.result : undefined;
  if (result?.outputPath === undefined) {
    return err(
      engineError(
        'JOB_NOT_FINISHED',
        `Job "${req.jobId}" is not a finished render.`,
        'Wait for it with job_status, then call look again.',
      ),
    );
  }
  return pickCanvas({ ...result, outputPath: result.outputPath }, req.canvas);
}

function pickCanvas(
  result: JobResult & { readonly outputPath: string },
  canvas: Canvas | undefined,
): Target {
  if (canvas === undefined) {
    const path = result.outputPath;
    return ok(result.report === undefined ? { path } : { path, report: result.report });
  }
  const output = result.outputs?.find((out) => out.canvas === canvas);
  if (output === undefined) {
    const made = result.outputs?.map((out) => out.canvas).join(', ') ?? 'one canvas';
    const hint = `This render made: ${made}.`;
    return err(engineError('CANVAS_NOT_RENDERED', `No ${canvas} file in this render.`, hint));
  }
  return ok({ path: output.outputPath, report: output.report });
}

async function targetFromPath(services: Services, outputPath: string): Promise<Target> {
  const resolved = resolveUserPath(outputPath, services.homeDir);
  if (!resolved.ok) {
    return resolved;
  }
  const facts = await services.files.inspect(resolved.value);
  return facts.ok ? ok({ path: facts.value.realPath }) : facts;
}
