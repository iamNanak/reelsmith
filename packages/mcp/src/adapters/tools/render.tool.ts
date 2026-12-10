import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { submitRender } from '../../application/render-reel.js';
import type { Services } from '../../application/services.js';
import { describeJob, errorResult, waitForJob } from './tool-kit.js';

const DESCRIPTION = `Render a saved plan (from plan_edit or revise) into MP4s in the Reelsmith folder (REELSMITH_HOME; by default ~/Movies/Reelsmith on macOS, ~/Videos/Reelsmith on Windows and Linux): one file per canvas in the plan ("take1.mp4" for 9:16, "take1 16x9.mp4" for 16:9, …), with captions, style cues, camera moves, data visuals, colour grade and sound effects. A file over 28 MB also gets a share copy under 28 MB for chat apps and mail ("take1 share.mp4"); the result names the file to share. A new render never overwrites an earlier one: it is written beside it as "take1 (2).mp4", and the result says so (check the new file, not the old one).
Waits up to about 40 s. If the render is done by then you get every output path plus any warnings (each with a hint); otherwise a jobId to poll with job_status. Rendering the same planId again returns the same job (and the same finished files) unless force is true.`;

export function registerRenderTool(server: McpServer, services: Services): void {
  server.registerTool(
    'render',
    {
      title: 'Render a reel',
      description: DESCRIPTION,
      inputSchema: {
        planId: z.string().min(1).describe('planId returned by plan_edit'),
        force: z
          .boolean()
          .optional()
          .describe('Render again even if this plan was already rendered'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ planId, force }, extra) => {
      const submitted = await submitRender(services, { planId, force });
      if (!submitted.ok) {
        return errorResult(submitted.error);
      }
      const job = await waitForJob({
        services,
        job: submitted.value,
        extra,
        waitMs: services.config.waitMs,
      });
      return describeJob(services, job);
    },
  );
}
