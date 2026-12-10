import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import { loadFreshAnalysis } from '../../application/find-clips.js';
import type { Services } from '../../application/services.js';
import { clipFrameTimes, type FrameTime } from '../../domain/clip-frames.js';
import type { ClipRecord } from '../../domain/clip-record.js';
import { LOOK_SIZE_PX, MAX_LOOK_FRAMES } from '../../domain/look.js';
import { clock, spanText } from './clip-lines.js';
import { stillContent } from './stills.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `See a clip found by find_clips: one JPEG per scene keyframe inside it (the best face of each shot, at least one per 10 s), labelled with the source time and shot, plus any scene notes saved before.
Describe what is on screen in each frame (people, setting, objects, on-screen text, what changes) and save the descriptions with update_clips as scenes; they are kept with the clip and count toward prompt matching. Up to 8 frames; size "small" (256 px, default) or "medium" (512 px).`;

export function registerClipFramesTool(server: McpServer, services: Services): void {
  server.registerTool(
    'clip_frames',
    {
      title: 'See the scenes of a clip',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        clipId: z.string().min(1).describe('A clip id from find_clips, e.g. "c12-87"'),
        size: z.enum(['small', 'medium']).default('small').describe('Longest edge: 256 or 512 px'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => clipFramesTool(services, args),
  );
}

async function clipFramesTool(
  services: Services,
  args: { analysisId: string; clipId: string; size: 'small' | 'medium' },
): Promise<CallToolResult> {
  const stored = await loadFreshAnalysis(services, args.analysisId);
  if (!stored.ok) return errorResult(stored.error);
  const clip = (await services.clips.loadClips(args.analysisId))?.clips.find(
    (c) => c.id === args.clipId,
  );
  if (clip === undefined) {
    return errorResult(
      engineError(
        'CLIP_ID_UNKNOWN',
        `There is no clip "${args.clipId}".`,
        'Use an id from find_clips.',
      ),
    );
  }
  const { analysis } = stored.value;
  const times = clipFrameTimes(clip, await keyframesOf(services, analysis, clip), MAX_LOOK_FRAMES);
  const grabbed = await services.grabber.grab({
    path: analysis.media.path,
    atMs: times.map((t) => t.atMs),
    maxSize: LOOK_SIZE_PX[args.size],
  });
  if (!grabbed.ok) return errorResult(grabbed.error);
  const labels = times.map((t) => frameLabel(t, clip));
  const { content, notes } = stillContent(grabbed.value, labels);
  const text = [
    `clip: ${clip.id} ${spanText(clip)}`,
    `frames: ${labels.join(', ')}`,
    ...notes,
    `next: describe each frame in one line and save them: update_clips { analysisId: "${args.analysisId}", clips: [{ clipId: "${clip.id}", scenes: [{ atMs, note }] }] }.`,
  ].join('\n');
  return textResult(text, { clipId: clip.id, frames: times }, content);
}

function frameLabel(time: FrameTime, clip: ClipRecord): string {
  const shot = time.shot === undefined ? '' : ` shot ${String(time.shot)}`;
  const note = clip.scenes?.[String(time.atMs)];
  return `${clock(time.atMs)} (atMs ${String(time.atMs)}${shot})${note === undefined ? '' : `: ${note}`}`;
}

/** The scan find_clips made (cached); none when the clip's shots are unknown. */
async function keyframesOf(
  services: Services,
  analysis: { id: string; media: { path: string; durationMs: number } },
  clip: ClipRecord,
): Promise<{ atMs: number; shot: number }[]> {
  if (services.shotScanner === undefined || clip.shots.length === 0) return [];
  const scanned = await services.shotScanner.scan({
    clipPath: analysis.media.path,
    analysisId: analysis.id,
    durationMs: analysis.media.durationMs,
  });
  if (!scanned.ok) return [];
  return scanned.value.flatMap((shot) =>
    shot.keyframes.map((k) => ({ atMs: k.atMs, shot: shot.index })),
  );
}
