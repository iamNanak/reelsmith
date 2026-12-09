import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { DEFAULT_WPM, MAX_WPM, MIN_WPM } from '@reelsmith/analyze';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { submitStory, type StoryRequest } from '../../application/story.js';
import { MAX_SCRIPT_WORDS } from '../../domain/story.js';
import { storySummary } from './story-summary.js';
import { describeJob, errorResult, waitForJob, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Make a story video with no footage: you write the script (from the user's topic or their own text), Reelsmith draws a moving colour backdrop and times every word.
Timing: a fixed reading pace (default ${String(DEFAULT_WPM)} words per minute, pace ${String(MIN_WPM)}–${String(MAX_WPM)}; a short pause at commas, a longer one at sentence ends, numbers timed as spoken). With voiceoverPath (the user's own local recording) the words are timed from the voice instead and the transcript is what was said.
If the style has a planning guide (list_assets shows it), write the script by its story-mode section before you call story.
Returns an analysisId (use it like analyze's), the numbered words ("[0.5s] 0:Sleep"), visual moments found in the script, and a starter plan: when the style has hook presets and you gave a title, its hook card (style.slots.hook) already shows the title, so rewrite it as a hook or clear it; fill style.slots and add visuals with data taken from the words, then plan_edit → render as for any clip. Stories lean on visuals and captions; keep a story under 3 minutes (about 430 words at ${String(DEFAULT_WPM)} wpm).
Past the wait budget you get a jobId: poll job_status, then call story again with the same arguments (instant once done).`;

const INPUT_SCHEMA = {
  script: z
    .string()
    .min(1)
    .describe(
      `The words to show, 1–${String(MAX_SCRIPT_WORDS)} words; written as it should read on screen (punctuation sets the pauses)`,
    ),
  title: z
    .string()
    .max(120)
    .optional()
    .describe(
      'Short title, no emoji; names the video file ("Why sleep matters.mp4") and starts the hook card text',
    ),
  pace: z
    .number()
    .int()
    .min(MIN_WPM)
    .max(MAX_WPM)
    .optional()
    .describe(`Reading pace in words per minute (default ${String(DEFAULT_WPM)})`),
  voiceoverPath: z
    .string()
    .min(1)
    .optional()
    .describe("Absolute path to the user's own voiceover recording; words are timed from it"),
  styleId: z
    .string()
    .min(1)
    .optional()
    .describe('Style to use (list_assets); also picks the backdrop colours'),
  transcriptPage: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('Word list page to return (1-based), for long scripts'),
};

export function registerStoryTool(server: McpServer, services: Services): void {
  server.registerTool(
    'story',
    {
      title: 'Make a story video from a script',
      description: DESCRIPTION,
      inputSchema: INPUT_SCHEMA,
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    (args, extra) => storyTool(services, { ...args, extra }),
  );
}

async function storyTool(
  services: Services,
  req: StoryRequest & { transcriptPage?: number | undefined; extra: ToolExtra },
): Promise<CallToolResult> {
  const submitted = await submitStory(services, req);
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
  return storySummary(services, {
    analysisId,
    page: req.transcriptPage ?? 1,
    styleId: req.styleId,
    title: req.title,
    voiced: req.voiceoverPath !== undefined,
  });
}
