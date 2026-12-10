import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EngineError } from '@reelsmith/schema';
import { registerAnalyzeTool } from './adapters/tools/analyze.tool.js';
import { registerEditReelPrompt } from './adapters/tools/edit-reel.prompt.js';
import { registerCloneStyleTool } from './adapters/tools/clone-style.tool.js';
import { registerExportSubtitlesTool } from './adapters/tools/export-subtitles.tool.js';
import { registerCheckBrollTool } from './adapters/tools/check-broll.tool.js';
import { registerFindBrollTool } from './adapters/tools/find-broll.tool.js';
import { registerFindVisualMomentsTool } from './adapters/tools/find-visual-moments.tool.js';
import { registerGetBrollTool } from './adapters/tools/get-broll.tool.js';
import { registerPlanBrollTool } from './adapters/tools/plan-broll.tool.js';
import { registerSourceBrollTool } from './adapters/tools/source-broll.tool.js';
import { registerInstallAssetsTool } from './adapters/tools/install-assets.tool.js';
import { registerJobStatusTool } from './adapters/tools/job-status.tool.js';
import { registerListAssetsTool } from './adapters/tools/list-assets.tool.js';
import { registerLookTool } from './adapters/tools/look.tool.js';
import { registerPlanEditTool } from './adapters/tools/plan-edit.tool.js';
import { registerRenderTool } from './adapters/tools/render.tool.js';
import { registerReviseTools } from './adapters/tools/revise.tool.js';
import { registerStoryTool } from './adapters/tools/story.tool.js';
import { GUIDE_RULE } from './adapters/tools/style-guides.js';
import { errorResult } from './adapters/tools/tool-kit.js';
import { SERVER_NAME, SERVER_VERSION, type Container } from './container.js';

const INSTRUCTIONS = `Reelsmith turns a raw phone clip into finished reels (9:16, and 16:9, 1:1, 4:5 or 4:3 when the plan lists them).
Flow: analyze (clipPath) → write an edit plan using the analysisId and word indexes → plan_edit (fix any issues it lists) → render (planId) → job_status until done → look to check frames (render's reply gives the times) → revise and render again; two review rounds at most. analyze and plan_edit also return craft hints and warnings (featured-word candidates, glue-word emphasis, missing music or camera, misheard names): act on them.
No footage (a topic or a script): write the script yourself, call story (script, optional title, pace, voiceoverPath, styleId) → it returns an analysisId, the timed words, visual moments and a starter plan → plan_edit → render as above.
B-roll: on a reel over 20 s, plan → approve → source → place → check. plan_broll (analysisId, planId) gives a director's table (per line: speaker, overlay or cover; graphic from the speaker's words, real receipt, named entity, CC0 photo or the user's folder); show it and wait for the user's approval; source_broll with the approved beats (and the public url for receipts: never write a post or headline yourself); revise with its add_visual commands (get_broll for picture picks); render; check_broll (planId, jobId) and look at its contact sheet. find_broll and get_broll still work alone for quick pictures. AI-generated B-roll is off.
Optional: list_assets (style, visual template, LUT, sound and profile ids, and optional font and model downloads; install_assets fetches them after you tell the user the size), find_visual_moments (where data visuals fit), clone_style (learn a style from the user's own 3–5 local reels). To change a saved plan use revise with edit commands, then render the new planId; undo and redo step back and forth. export_subtitles (jobId of a finished render) writes an SRT/VTT file beside the reel when the user wants subtitles to upload.
${GUIDE_RULE}
You only write the plan; Reelsmith draws every pixel.`;

export const TOOL_NAMES = [
  'analyze',
  'plan_edit',
  'render',
  'job_status',
  'look',
  'list_assets',
  'find_visual_moments',
  'find_broll',
  'get_broll',
  'plan_broll',
  'source_broll',
  'check_broll',
  'clone_style',
  'revise',
  'undo',
  'redo',
  'story',
  'install_assets',
  'export_subtitles',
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
  registerJobStatusTool(server, services);
  registerLookTool(server, services);
  registerListAssetsTool(server, services);
  registerFindVisualMomentsTool(server, services);
  registerFindBrollTool(server, services);
  registerGetBrollTool(server, services);
  registerPlanBrollTool(server, services);
  registerSourceBrollTool(server, services);
  registerCheckBrollTool(server, services);
  registerCloneStyleTool(server, services);
  registerReviseTools(server, services);
  registerStoryTool(server, services);
  registerInstallAssetsTool(server, services);
  registerExportSubtitlesTool(server, services);
  registerEditReelPrompt(server, services);
  return server;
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
