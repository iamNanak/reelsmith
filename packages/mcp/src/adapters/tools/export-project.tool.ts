import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { submitExportProject } from '../../application/export-project.js';
import type { Services } from '../../application/services.js';
import { describeJob, errorResult, waitForJob } from './tool-kit.js';

const DESCRIPTION = `Export a finished render as an editable project for pro editors, beside the reel: take1.fcpxml (FCPXML 1.10 for Final Cut Pro and DaVinci Resolve), "take1 premiere.xml" (Premiere Pro XML), "take1 overlay.mov" (our captions, featured words, hook card and visuals alone, ProRes 4444 with transparency) and take1.srt. Both timelines hold the original clip cut into the kept spans on track 1 (canvas size and frame rate of the reel, frame-exact cuts) and the overlay on track 2, so an editor can re-cut the footage and keep our look on top. The captions are also in the FCPXML as switched-off titles to restyle. The editor needs the original clip where it was when it was analysed; camera moves, colour grade, music, sound effects and loudness stay in the reel only.
Call it after render, only when the user wants to keep editing in Final Cut Pro, Resolve or Premiere. overlay: false skips the overlay (much faster; only the timelines and SRT).
Waits up to about 40 s. If the export is done by then you get every file path; otherwise a jobId to poll with job_status (the overlay re-draws every frame, about as long as the render). The same jobId and overlay choice returns the same job unless force is true; a forced export rewrites the same files.`;

export function registerExportProjectTool(server: McpServer, services: Services): void {
  server.registerTool(
    'export_project',
    {
      title: 'Export to Final Cut, Resolve or Premiere',
      description: DESCRIPTION,
      inputSchema: {
        jobId: z.string().min(1).describe('jobId of a finished render'),
        overlay: z
          .boolean()
          .optional()
          .describe('Also render the graphics overlay (ProRes 4444 with alpha); default true'),
        force: z.boolean().optional().describe('Export again even if this render was exported'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ jobId, overlay, force }, extra) => {
      const submitted = await submitExportProject(services, {
        jobId,
        overlay: overlay !== false,
        ...(force === undefined ? {} : { force }),
      });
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
