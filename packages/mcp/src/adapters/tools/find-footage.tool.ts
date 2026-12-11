import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { inPointMs } from '../../domain/footage-pick.js';
import type { FootageFile, FootageReport } from '../../ports/broll-library.port.js';
import { errorResult, textResult, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `List the shots Reelsmith found in the long videos of the user's B-roll folder (REELSMITH_BROLL_DIR): each video is cut at its scene changes (and soft cuts), black, fading, near-still and title-card stretches are left out (a title card is used only on a line that names the file), letterbox bars, burned-in subtitles or banners along the bottom and corner logos are cropped off (a shot left with too little picture is dropped), wide footage is shown as a 4:3 window on white, and a shot blown up more than 1.3x (REELSMITH_FOOTAGE_MAX_UPSCALE) is marked soft and never used. No shot is used twice in a reel. A first link in the video's notes file (clip.mp4.txt) is its original URL, written to the credits file beside the reel. Per file: the shot count, what was left out, and per shot its id, times, tags (file and folder words, "dark", "busy"…) and a thumbnail path; up to \`previews\` thumbnails come back as pictures. With lengthMs, each shot also says where a piece that long starts (its in-point, clear of the cuts).
source_broll already gives every picture beat a fresh shot when the folder has footage; call this to show the user what was found, or to swap a beat's shot: revise { op: "update_visual", id, changes: { data: { video: path, startMs: inMs } } }. The first look at a new video indexes it (about 10 s a minute of footage, cached by file); what is not done in time is listed as pending: call again.`;

const WAIT_MS = 30_000;

export function registerFindFootageTool(server: McpServer, services: Services): void {
  server.registerTool(
    'find_footage',
    {
      title: 'Shots in my footage',
      description: DESCRIPTION,
      inputSchema: {
        file: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe('Only this video (its path inside the B-roll folder, from an earlier reply)'),
        lengthMs: z
          .number()
          .int()
          .min(500)
          .max(10_000)
          .optional()
          .describe("How long the piece to swap in plays (the visual's time on screen)"),
        previews: z.number().int().min(0).max(24).default(8).describe('Thumbnails to send'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args, extra) => run(services, args, extra),
  );
}

interface Args {
  file?: string | undefined;
  lengthMs?: number | undefined;
  previews: number;
}

const s = (ms: number) => (ms / 1000).toFixed(1);

function fileLine(f: FootageFile, maxUpscale: number): string {
  const { short, black, static: still, overlay } = f.dropped;
  const soft = f.shots.filter((shot) => shot.soft).length;
  const softNote =
    soft === 0
      ? ''
      : `; ${String(soft)} too soft (blown up past ${String(maxUpscale)}x), never used`;
  return `${f.file} (${s(f.durationMs)} s, ${String(f.width)}×${String(f.height)}): ${String(f.shots.length)} shots; left out ${String(short)} short, ${String(black)} black or fading, ${String(still)} still, ${String(overlay)} mostly bars, burned-in text or logo${softNote}`;
}

function shaped(files: readonly FootageFile[], lengthMs: number | undefined) {
  return files.map((f) => ({
    ...f,
    shots: f.shots.map((shot) => ({
      ...shot,
      ...(lengthMs === undefined ? {} : { inMs: inPointMs(shot, lengthMs) }),
    })),
  }));
}

async function previews(files: readonly FootageFile[], count: number) {
  const shots = files.flatMap((f) => f.shots).slice(0, count);
  const read = await Promise.all(
    shots.map(async (shot) => ({
      shot,
      data:
        shot.thumbnail === undefined
          ? undefined
          : await readFile(shot.thumbnail).catch(() => undefined),
    })),
  );
  return read.flatMap(({ shot, data }) =>
    data === undefined
      ? []
      : [
          { type: 'text' as const, text: shot.id },
          { type: 'image' as const, data: data.toString('base64'), mimeType: 'image/jpeg' },
        ],
  );
}

function linesOf(report: FootageReport, files: readonly FootageFile[]): string[] {
  return [
    `footage: ${String(files.reduce((n, f) => n + f.shots.length, 0))} shots in ${String(files.length)} videos`,
    ...files.map((f) => fileLine(f, report.maxUpscale)),
    ...report.pending.map((file) => `${file}: still indexing (pending)`),
    ...report.problems.map((p) => `${p.file}: could not be indexed: ${p.message}`),
    report.pending.length > 0
      ? 'next: call find_footage again in a minute for the pending videos.'
      : 'next: source_broll hands these shots to picture beats; to swap a beat\'s shot, revise { op: "update_visual", id, changes: { data: { video, startMs } } } with a shot\'s path and inMs.',
  ];
}

async function run(services: Services, args: Args, extra: ToolExtra): Promise<CallToolResult> {
  const { broll } = services;
  if (broll.footage === undefined)
    return errorResult(
      engineError(
        'FOOTAGE_OFF',
        'There is no B-roll folder to read footage from.',
        'Set REELSMITH_BROLL_DIR to a folder with your videos and restart the agent app.',
      ),
    );
  const report = await broll.footage({ waitMs: WAIT_MS, signal: extra.signal });
  const chosen = report.files.filter((f) => args.file === undefined || f.file === args.file);
  if (args.file !== undefined && chosen.length === 0 && !report.pending.includes(args.file)) {
    const known = report.files.map((f) => f.file).join(', ') || 'none';
    return errorResult(
      engineError(
        'FOOTAGE_UNKNOWN',
        `No video "${args.file}" in the B-roll folder.`,
        `Videos: ${known}.`,
      ),
    );
  }
  const files = shaped(chosen, args.lengthMs);
  const structured = { files, pending: report.pending, problems: report.problems };
  return textResult(
    linesOf(report, chosen).join('\n'),
    structured,
    await previews(chosen, args.previews),
  );
}
