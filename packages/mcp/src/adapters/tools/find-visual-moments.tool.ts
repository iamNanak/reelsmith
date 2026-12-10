import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import type { VisualMomentInfo, VisualTemplateInfo } from '../../ports/catalog.port.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Suggest where data visuals could go in an analysed clip: numbered steps, years, "from X to Y" changes, comparisons, percentages, multiples, big numbers and places, found in the transcript by plain rules (no guessing).
Each suggestion gives the word span (use it as the visual's anchor), the template that usually fits, the words as spoken and the numbers or places read from them. You decide which to use: add them to the plan's visuals with data filled from the words (never invent numbers), then plan_edit or revise checks them. For real pictures (photo B-roll) call find_broll instead.`;

export function registerFindVisualMomentsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'find_visual_moments',
    {
      title: 'Find moments for data visuals',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ analysisId }) => findMoments(services, analysisId),
  );
}

async function findMoments(services: Services, analysisId: string): Promise<CallToolResult> {
  const stored = await services.work.loadAnalysis(analysisId);
  if (!stored.ok) {
    return errorResult(stored.error);
  }
  const moments = services.visuals.findMoments(stored.value.analysis.transcript.words);
  const templates = services.visuals.listTemplates();
  const lines = [
    `analysisId: ${analysisId}`,
    `moments (${String(moments.length)}):`,
    ...moments.map(momentLine),
    ...templateLines(moments, templates),
    moments.length === 0
      ? 'next: nothing stood out; a visual still works anywhere you choose (call list_assets for templates).'
      : "next: add the ones you want to the plan's visuals ({ id, template, anchor: { startWord, endWord }, layout, data }) and check them with plan_edit or revise.",
  ];
  return textResult(lines.join('\n'), { analysisId, moments });
}

export function momentLine(moment: VisualMomentInfo, i: number): string {
  const read = [
    moment.numbers === undefined ? '' : ` numbers [${moment.numbers.join(', ')}]`,
    moment.places === undefined ? '' : ` places [${moment.places.join(', ')}]`,
  ].join('');
  return `  ${String(i + 1)}. words ${String(moment.startWord)}–${String(moment.endWord)} "${moment.text}" → ${moment.template} (${moment.kind}: ${moment.reason})${read}`;
}

/** The suggested templates' summaries and layouts, so the agent can fill their data. */
export function templateLines(
  moments: readonly VisualMomentInfo[],
  templates: readonly VisualTemplateInfo[],
): string[] {
  const used = new Set(moments.map((moment) => moment.template));
  const shown = templates.filter((template) => used.has(template.id));
  if (shown.length === 0) {
    return [];
  }
  return [
    'templates:',
    ...shown.map(
      (t) =>
        `  ${t.id} (layouts: ${t.layouts.join(', ')}): ${t.summary} Example data: ${JSON.stringify(t.example)}`,
    ),
  ];
}
