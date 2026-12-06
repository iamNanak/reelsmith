import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { submitRender } from '../../application/render-reel.js';
import type { Services } from '../../application/services.js';
import { describeJob, errorResult, waitForJob } from './tool-kit.js';

const DESCRIPTION = `Render a saved plan (from plan_edit) into a vertical MP4 in ~/Movies/Reelsmith.
Waits up to about 40 s. If the render is done by then you get the output path; otherwise a jobId to poll with job_status. Rendering the same planId again returns the same job (and the same finished file) unless force is true.`;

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
