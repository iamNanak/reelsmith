import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { checkWindows, type CheckedWindow, type WindowPick } from '../../application/broll-qc.js';
import type { Services } from '../../application/services.js';
import type { BrollResearchKit } from '../../ports/broll-research.port.js';
import { windowLine, withKit } from './broll-research-text.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `QC the moments you picked on a candidate's low-res proxy (or the user's own file), before anything high-res is downloaded. For each window (candidate, beat, in/out seconds in the source) it reads frames 0, mid and last plus the frames next to each edge and checks: letterbox bars, burned-in subtitles, banners and tickers (trimmed off), still corner logos or HUDs (trimmed off the side), a shot change at either edge (reject: move the window), where the detail sits, and the crop: wide footage becomes a ~4:3 crop at 1080 wide (1080×810 on white), tall footage fills the frame, and any crop blown up more than 1.3x from the high-res download (downloadHeight) is rejected.
It sends the three stills: look at them and call again with eyes (logos, HUD, cursor, subtitles, subject centred, shows the claim); a window passes only with clean eyes. Re-checking the same window replaces its result. Next: plan_broll_download with kind "sections".`;

const RegionSchema = z.strictObject({
  x0: z.number().min(0).max(1),
  x1: z.number().min(0).max(1),
  y0: z.number().min(0).max(1),
  y1: z.number().min(0).max(1),
});

const EyesSchema = z.strictObject({
  logos: z.boolean().describe('A logo, channel bug or watermark is visible'),
  hud: z.boolean().describe('Game HUD, player UI or perf overlay is visible'),
  cursor: z.boolean().describe('A mouse cursor is visible'),
  subtitles: z.boolean().describe('Burned-in subtitles or captions are visible'),
  subjectCentred: z.boolean().describe('The subject sits in the middle of the crop'),
  showsClaim: z.boolean().describe('The frames show the claimed thing, not just the scene'),
});

const WindowSchema = z.strictObject({
  candidate: z.string().min(1).max(8).describe('Candidate id from log_broll_candidate'),
  beat: z.string().min(1).max(6).describe('Beat id from research_broll'),
  inSec: z.number().min(0).describe('Start, seconds in the source video'),
  outSec: z.number().positive().describe('End, seconds in the source video'),
  cx: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Horizontal centre of the crop (default: middle)'),
  region: RegionSchema.optional().describe('Part of the frame the crop must stay inside'),
  eyes: EyesSchema.optional().describe('What you saw on the stills of an earlier call'),
});

function stillsOf(checked: readonly CheckedWindow[]): CallToolResult['content'] {
  return checked.flatMap((c) =>
    c.stills.flatMap((still, k) => [
      {
        type: 'text' as const,
        text: `${c.window.id} ${['first', 'mid', 'last'][k] ?? ''} (${String(still.atMs)} ms in the file)`,
      },
      {
        type: 'image' as const,
        data: Buffer.from(still.jpeg).toString('base64'),
        mimeType: 'image/jpeg',
      },
    ]),
  );
}

export function registerBrollWindowTool(server: McpServer, services: Services): void {
  server.registerTool(
    'check_broll_window',
    {
      title: 'QC picked B-roll moments',
      description: DESCRIPTION,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        windows: z.array(WindowSchema).min(1).max(8),
        downloadHeight: z
          .number()
          .int()
          .min(360)
          .max(2160)
          .default(1080)
          .describe('Height the sections will be downloaded at'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args, extra) =>
      withKit(services, (kit) => check({ services, kit, args, signal: extra.signal })),
  );
}

interface CheckArgs {
  researchId: string;
  windows: WindowPick[];
  downloadHeight: number;
}

async function check(at: {
  services: Services;
  kit: BrollResearchKit;
  args: CheckArgs;
  signal: AbortSignal;
}): Promise<CallToolResult> {
  const { args } = at;
  const checked = await checkWindows(
    { kit: at.kit, grabber: at.services.grabber },
    { ...args, signal: at.signal },
  );
  if (!checked.ok) return errorResult(checked.error);
  const windows = checked.value.checked.map((c) => c.window);
  const waiting = windows.some((w) => w.verdict === 'needs-eyes');
  const lines = [
    `researchId: ${args.researchId}`,
    `windows (${String(windows.length)}):`,
    ...windows.map(windowLine),
    waiting
      ? 'next: look at the stills and call check_broll_window again with eyes for each NEEDS-EYES window.'
      : 'next: when enough windows pass, plan_broll_download with kind "sections" and show the user the list.',
  ];
  const structured = { researchId: args.researchId, windows };
  return textResult(lines.join('\n'), structured, stillsOf(checked.value.checked));
}
