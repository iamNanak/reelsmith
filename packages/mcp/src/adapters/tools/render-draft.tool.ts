import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CanvasSchema, engineError } from '@reelsmith/schema';
import { z } from 'zod';
import type { DraftRequest } from '../../application/draft-prepare.js';
import type { DraftAnswer } from '../../application/draft-reel.js';
import type { Services } from '../../application/services.js';
import { LOOK_SHAPE, lookOf } from './render-look-input.js';
import { SOUND_SHAPE, soundOptions } from './render-sound-input.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Draw a quick low-resolution preview of up to 10 s of a saved plan (editors use it; it is not a finished reel): an MP4 window of the reel's own frames at the playhead, plus the reel's full audio, in the Reelsmith work folder. Same frames as render, downscaled; every second frame at 25 fps and up. A repeated call returns the cached files at once; a new call replaces a running one. For the finished reel call render.`;

const INPUT = {
  planId: z.string().min(1).describe('planId from plan_edit or revise'),
  startMs: z.number().int().min(0).describe('Output time (ms) the draft starts at'),
  endMs: z
    .number()
    .int()
    .min(1)
    .describe('Output time (ms) it ends at; at most 10 000 ms after startMs'),
  canvas: CanvasSchema.optional().describe(
    "One of the plan's canvases; the plan's first when absent",
  ),
  scale: z
    .union([z.literal(0.25), z.literal(0.5), z.literal(1)])
    .optional()
    .describe('Draft size against the canvas (default 0.5)'),
  stride: z
    .union([z.literal(1), z.literal(2), z.literal('auto')])
    .optional()
    .describe('Draw every frame (1) or every second (2); auto: 2 at 25 fps and up'),
  audio: z.boolean().optional().describe("Also return the reel's audio master (default true)"),
  ...SOUND_SHAPE,
  ...LOOK_SHAPE,
};

const seconds = (ms: number): string => (ms / 1000).toFixed(3);

/** The reply's values: fps as an exact number (num/den), the audio master's fields when present. */
function structuredOf(answer: DraftAnswer): Record<string, unknown> {
  const { fps, audioError, ...rest } = answer;
  return {
    ...rest,
    fps: fps.num / fps.den,
    ...(audioError === undefined ? {} : { audioError: { ...audioError } }),
  };
}

function linesOf(answer: DraftAnswer): string[] {
  const fps = Number((answer.fps.num / answer.fps.den).toFixed(3));
  const window = `${seconds(answer.startMs)}–${seconds(answer.endMs)} s`;
  return [
    `videoPath: ${answer.videoPath}`,
    ...(answer.audioPath === undefined ? [] : [`audioPath: ${answer.audioPath}`]),
    ...(answer.audioError === undefined
      ? []
      : [`audio: not drawn (${answer.audioError.code}: ${answer.audioError.message})`]),
    `frames: ${String(answer.frameCount)} from frame ${String(answer.firstFrame)} at ${String(fps)} fps (${window})`,
    `cached: ${answer.cached ? 'yes' : 'no'}`,
    `next: append the window at ${seconds(answer.startMs)} s in a media player; call render for the finished reel.`,
  ];
}

export function registerRenderDraftTool(server: McpServer, services: Services): void {
  server.registerTool(
    'render_draft',
    {
      title: 'Draw a draft preview window',
      description: DESCRIPTION,
      inputSchema: INPUT,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input, extra) => {
      const drafts = services.drafts;
      if (drafts === undefined) {
        return errorResult(engineError('DRAFT_UNAVAILABLE', 'This server cannot draw drafts.'));
      }
      // The host cancelling the call (or the Studio aborting its fetch) cancels this draft.
      const answer = await drafts.draft(askOf(input), extra.signal);
      if (!answer.ok) return errorResult(answer.error);
      return textResult(linesOf(answer.value).join('\n'), structuredOf(answer.value));
    },
  );
}

type Input = z.infer<z.ZodObject<typeof INPUT>>;

/** The tool's input as a draft request, with the documented defaults. */
function askOf(input: Input): DraftRequest {
  const { planId, startMs, endMs, canvas, scale, stride, audio } = input;
  const { enhanceAudio, censor, ...look } = input;
  return {
    planId,
    startMs,
    endMs,
    ...(canvas === undefined ? {} : { canvas }),
    scale: scale ?? 0.5,
    stride: stride ?? 'auto',
    audio: audio ?? true,
    options: soundOptions({ enhanceAudio, censor }),
    look: lookOf(pickLook(look)),
  };
}

/** Only the look fields (the rest of the input is the draft's own). */
function pickLook(input: Record<string, unknown>): Record<string, unknown> {
  const keys = Object.keys(LOOK_SHAPE);
  return Object.fromEntries(Object.entries(input).filter(([key]) => keys.includes(key)));
}
