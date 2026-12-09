import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  exportSubtitles,
  type ExportedSubtitles,
  type WrittenSubtitle,
} from '../../application/export-subtitles.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Write subtitle files (SRT, and VTT on request) for a finished render, beside the reel: take1.mp4 → take1.srt. The text is the spoken words as the captions show them (cuts, overrides and replace rules applied), in sentence-sized cues, never upper-cased, even when captions are off. Pure text work, answers at once, no re-render.
translation: true also writes the plan's captions.translation as take1.<lang>.srt next to take1.srt (lang as in the plan, e.g. take1.en.srt): one cue per translation segment, lined up with the spoken file (whenever the plan has a translation, spoken cues break at its segments). It works whether or not the translation is drawn (show: false keeps it for the file only). A plan without captions.translation gives SUBTITLES_NO_TRANSLATION and writes nothing; SUBTITLE_CUE_LONG warns about a segment over 7 s or two lines of 42 characters (written whole: shorten or split it).
Call it after a render finishes, only when the user wants subtitles to upload (YouTube takes SRT or VTT, LinkedIn takes SRT; Reels and TikTok usually have no subtitle upload). A reel in several canvases gets one file per language and format, named after the first. Calling again rewrites the same files.`;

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
        translation: z
          .boolean()
          .optional()
          .describe(
            "Also write the plan's captions.translation as take1.<lang>.srt (one per format); default false",
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => exportSubtitlesTool(services, args),
  );
}

function fileLine(file: WrittenSubtitle): string {
  const lang = file.lang === undefined ? '' : ` (translation, ${file.lang})`;
  return `subtitles: ${file.path}${lang}`;
}

function replyOf(done: ExportedSubtitles): CallToolResult {
  const { files, warnings } = done;
  const translated = files.some((file) => file.lang !== undefined);
  const lines = [
    ...files.map(fileLine),
    ...(warnings.length === 0 ? [] : [`warnings: ${formatIssues(warnings)}`]),
    translated
      ? 'next: upload each file with the video under its own language. YouTube: SRT or VTT. LinkedIn: SRT.'
      : 'next: upload the file with the video. YouTube: SRT or VTT. LinkedIn: SRT.',
  ];
  const structured = { subtitles: files, ...(warnings.length === 0 ? {} : { warnings }) };
  return textResult(lines.join('\n'), structured);
}

async function exportSubtitlesTool(
  services: Services,
  args: {
    jobId: string;
    formats?: ('srt' | 'vtt')[] | undefined;
    translation?: boolean | undefined;
  },
): Promise<CallToolResult> {
  const formats = args.formats ?? ['srt'];
  const translation = args.translation === true;
  const done = await exportSubtitles(services, { jobId: args.jobId, formats, translation });
  if (!done.ok) {
    return errorResult(done.error);
  }
  const { files, warnings } = done.value;
  services.logger.info('subtitles exported', {
    jobId: args.jobId,
    files: files.length,
    warnings: warnings.length,
  });
  return replyOf(done.value);
}
