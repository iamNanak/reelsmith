import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EngineError } from '@reelsmith/schema';
import { registerAnalyzeTool } from './adapters/tools/analyze.tool.js';
import { registerBrollCreditsTools } from './adapters/tools/broll-credits.tool.js';
import { registerBrollFetchTools } from './adapters/tools/broll-fetch.tool.js';
import { registerBrollResearchTools } from './adapters/tools/broll-research.tool.js';
import { registerBrollWindowTool } from './adapters/tools/broll-window.tool.js';
import { registerBrandVocabularyTool } from './adapters/tools/brand-vocabulary.tool.js';
import { registerDownloadVideoTool } from './adapters/tools/download-video.tool.js';
import { registerEditReelPrompt } from './adapters/tools/edit-reel.prompt.js';
import { registerClipCopyPrompt } from './adapters/tools/clip-copy.prompt.js';
import { registerClipFramesTool } from './adapters/tools/clip-frames.tool.js';
import { registerClipToPlanTool } from './adapters/tools/clip-to-plan.tool.js';
import { registerCloneStyleTool } from './adapters/tools/clone-style.tool.js';
import { registerExportProjectTool } from './adapters/tools/export-project.tool.js';
import { registerExportSubtitlesTool } from './adapters/tools/export-subtitles.tool.js';
import { registerCheckBrollTool } from './adapters/tools/check-broll.tool.js';
import { registerFindBrollTool } from './adapters/tools/find-broll.tool.js';
import { registerFindClipsTool } from './adapters/tools/find-clips.tool.js';
import { registerFindFootageTool } from './adapters/tools/find-footage.tool.js';
import { registerFindIconTool } from './adapters/tools/find-icon.tool.js';
import { registerFindVisualMomentsTool } from './adapters/tools/find-visual-moments.tool.js';
import { registerGetBrollTool } from './adapters/tools/get-broll.tool.js';
import { registerPlanBrollTool } from './adapters/tools/plan-broll.tool.js';
import { registerSourceBrollTool } from './adapters/tools/source-broll.tool.js';
import { registerInstallAssetsTool } from './adapters/tools/install-assets.tool.js';
import { registerJobStatusTool } from './adapters/tools/job-status.tool.js';
import { registerListAssetsTool } from './adapters/tools/list-assets.tool.js';
import { registerLookTool } from './adapters/tools/look.tool.js';
import { registerPlanEditTool } from './adapters/tools/plan-edit.tool.js';
import { registerRenderDraftTool } from './adapters/tools/render-draft.tool.js';
import { registerRenderTool } from './adapters/tools/render.tool.js';
import { registerReviseTools } from './adapters/tools/revise.tool.js';
import { registerStoryTool } from './adapters/tools/story.tool.js';
import { registerUpdateClipsTool } from './adapters/tools/update-clips.tool.js';
import { GUIDE_RULE } from './adapters/tools/style-guides.js';
import { errorResult } from './adapters/tools/tool-kit.js';
import { SERVER_NAME, SERVER_VERSION, type Container } from './container.js';

const INSTRUCTIONS = `Reelsmith turns a raw phone clip into finished reels (9:16, and 16:9, 1:1, 4:5 or 4:3 when the plan lists them).
Flow: analyze (clipPath) → write an edit plan using the analysisId and word indexes → plan_edit (fix any issues it lists) → render (planId) → job_status until done → look to check frames (render's reply gives the times) → revise and render again; two review rounds at most. analyze and plan_edit also return craft hints and warnings (featured-word candidates, glue-word emphasis, missing music or camera, misheard names): act on them.
A long video to cut into shorts: analyze → find_clips (clipPath's analysisId, optional prompt and length) → clip_frames to describe each clip's scenes → the clip_copy prompt for titles → update_clips → clip_to_plan (clipId, canvases) → render each clip as above.
A YouTube link instead of a file: download_video (url, optional from/to) → analyze (the returned path) → as above.
No footage (a topic or a script): write the script yourself, call story (script, optional title, pace, voiceoverPath, styleId) → it returns an analysisId, the timed words, visual moments and a starter plan → plan_edit → render as above.
B-roll: on a reel over 20 s, plan → approve → source → place → check. plan_broll (analysisId, planId) gives a director's table (per line: speaker, overlay or cover; graphic from the speaker's words, real receipt, named entity, CC0 photo or the user's folder); show it and wait for the user's approval; source_broll with the approved beats (and the public url for receipts: never write a post or headline yourself); revise with its add_visual commands (get_broll, with the planId, for picture picks); render; check_broll (planId, jobId) and look at its contact sheet. When the user's B-roll folder holds long videos (a trailer, news footage), source_broll gives picture beats fresh 1.5–3 s shots of them; find_footage lists the shots (to show the user or swap one). find_broll and get_broll still work alone for quick pictures. AI-generated B-roll is off.
Real footage (news, launches, trending topics): research_broll gives the beats and the searches to run with your own web tools (X first, then official channels, creators, news) → log_broll_candidate → plan_broll_download (proxies; show the list, wait for the user's yes) → download_broll → check_broll_window (look at the stills, call again with eyes) → plan_broll_download (sections; yes again) → download_broll → place_broll_windows → revise → render → write_broll_credits.
Optional: list_assets (style, visual template, LUT, sound and profile ids, and optional font, model, music and emoji downloads; install_assets fetches them after you tell the user the size), find_visual_moments (where data visuals fit), find_icon (an icon or emoji name for a visual's glyph), clone_style (learn a style from the user's own 3–5 local reels), broll in the plan (the user's own photos and video clips over chosen words; plan_edit lists the fields). To change a saved plan use revise with edit commands, then render the new planId; undo and redo step back and forth. After plan_edit, revise with { op: "auto_motion" } adds camera motion and whooshes across the reel; do it by default on a talking head. export_subtitles (jobId of a finished render) writes an SRT/VTT file beside the reel when the user wants subtitles to upload. export_project (same jobId) writes Final Cut Pro / Resolve / Premiere timelines plus a transparent graphics overlay when the user wants to keep editing in a pro editor. brand_vocabulary saves names the user wants spelled one way in every reel; plan_edit applies them. render's enhanceAudio cleans a hissy or noisy voice, and its censor option bleeps curse words and masks them in the captions.
${GUIDE_RULE}
Optional: render_draft draws a quick low-resolution preview window of a plan (for editors); agents finish with render.
You only write the plan; Reelsmith draws every pixel.`;

export const TOOL_NAMES = [
  'analyze',
  'plan_edit',
  'render',
  'render_draft',
  'job_status',
  'look',
  'list_assets',
  'find_visual_moments',
  'find_icon',
  'find_broll',
  'get_broll',
  'plan_broll',
  'source_broll',
  'find_footage',
  'check_broll',
  'research_broll',
  'log_broll_candidate',
  'check_broll_window',
  'plan_broll_download',
  'download_broll',
  'place_broll_windows',
  'write_broll_credits',
  'clone_style',
  'revise',
  'undo',
  'redo',
  'story',
  'install_assets',
  'download_video',
  'export_subtitles',
  'export_project',
  'brand_vocabulary',
  'find_clips',
  'clip_frames',
  'update_clips',
  'clip_to_plan',
] as const;

/** Builds the MCP server with every tool (TOOL_NAMES). */
export function createServer(container: Container): McpServer {
  const server = new McpServer(
    { name: container.serverName, version: container.serverVersion },
    { instructions: INSTRUCTIONS },
  );
  const { services } = container;
  registerAnalyzeTool(server, services);
  registerPlanEditTool(server, services);
  registerRenderTool(server, services);
  registerRenderDraftTool(server, services);
  registerJobStatusTool(server, services);
  registerLookTool(server, services);
  registerListAssetsTool(server, services);
  registerFindVisualMomentsTool(server, services);
  registerFindIconTool(server);
  registerFindBrollTool(server, services);
  registerGetBrollTool(server, services);
  registerPlanBrollTool(server, services);
  registerSourceBrollTool(server, services);
  registerFindFootageTool(server, services);
  registerCheckBrollTool(server, services);
  registerBrollResearchTools(server, services);
  registerBrollWindowTool(server, services);
  registerBrollFetchTools(server, services);
  registerBrollCreditsTools(server, services);
  registerCloneStyleTool(server, services);
  registerReviseTools(server, services);
  registerStoryTool(server, services);
  registerInstallAssetsTool(server, services);
  registerDownloadVideoTool(server, services);
  registerExportSubtitlesTool(server, services);
  registerExportProjectTool(server, services);
  registerBrandVocabularyTool(server, services);
  registerFindClipsTool(server, services);
  registerClipFramesTool(server, services);
  registerUpdateClipsTool(server, services);
  registerClipToPlanTool(server, services);
  registerPrompts(server, services);
  return server;
}

function registerPrompts(server: McpServer, services: Container['services']): void {
  registerEditReelPrompt(server, services);
  registerClipCopyPrompt(server, services);
}

/**
 * A server whose tools all answer with the start-up error, so the host shows the agent
 * why Reelsmith cannot work (and how to fix it) instead of a silent failed connection.
 */
export function createUnavailableServer(error: EngineError): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  for (const name of TOOL_NAMES) {
    server.registerTool(name, { description: `Unavailable: ${error.message}` }, () =>
      errorResult(error),
    );
  }
  return server;
}
