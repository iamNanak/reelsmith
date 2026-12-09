import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { exportSubtitles } from '../../application/export-subtitles.js';
import type { Services } from '../../application/services.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Write subtitle files (SRT, and VTT on request) for a finished render, beside the reel: take1.mp4 → take1.srt. The text is the spoken words as the captions show them (cuts, overrides and replace rules applied), in sentence-sized cues, never upper-cased, even when captions are off. Pure text work, answers at once, no re-render.
Call it after a render finishes, only when the user wants subtitles to upload (YouTube takes SRT or VTT, LinkedIn takes SRT; Reels and TikTok usually have no subtitle upload). A reel in several canvases gets one file, named after the first. Calling again rewrites the same files.`;

export function registerExportSubtitlesTool(server: McpServer, services: Services): void {
  server.registerTool(
    'export_subtitles',
    {
      title: 'Export subtitle files',
      description: DESCRIPTION,
      inputSchema: {
        jobId: z.string().min(1).describe('jobId of a finished render'),
        formats: z
          .array(z.enum(['srt', 'vtt']))
          .min(1)
          .max(6)
          .optional()
          .describe('Files to write; default ["srt"]'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => exportSubtitlesTool(services, args),
  );
}

async function exportSubtitlesTool(
  services: Services,
  args: { jobId: string; formats?: ('srt' | 'vtt')[] | undefined },
): Promise<CallToolResult> {
  const formats = args.formats ?? ['srt'];
  const done = await exportSubtitles(services, { jobId: args.jobId, formats });
  if (!done.ok) {
    return errorResult(done.error);
  }
  services.logger.info('subtitles exported', { jobId: args.jobId, files: done.value.length });
  const lines = [
    ...done.value.map((file) => `subtitles: ${file.path}`),
    'next: upload the file with the video. YouTube: SRT or VTT. LinkedIn: SRT.',
  ];
  return textResult(lines.join('\n'), { subtitles: done.value });
}
