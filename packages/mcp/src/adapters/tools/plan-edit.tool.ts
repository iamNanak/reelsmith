import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { planEdit } from '../../application/plan-edit.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { textResult } from './tool-kit.js';

const DESCRIPTION = `Check and save an edit plan (edit-plan version 1). Returns a planId to pass to render, plus any warnings.
If the plan has problems you get every problem at once (errors first), each with the path in the plan, a message and a hint; fix them all and call plan_edit again.
The plan must name the analysisId returned by analyze for the same clip. Words are referenced by their transcript index.`;

export function registerPlanEditTool(server: McpServer, services: Services): void {
  server.registerTool(
    'plan_edit',
    {
      title: 'Check and save an edit plan',
      description: DESCRIPTION,
      inputSchema: {
        plan: z
          .union([z.record(z.string(), z.unknown()), z.string()])
          .describe('The edit plan as a JSON object (preferred) or a JSON string'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ plan }) => {
      const outcome = await planEdit(services, plan);
      if (!outcome.ok) {
        return {
          ...textResult(formatIssues(outcome.issues), { issues: outcome.issues }),
          isError: true,
        };
      }
      const lines = [`planId: ${outcome.planId}`];
      if (outcome.warnings.length > 0) {
        lines.push(formatIssues(outcome.warnings));
      }
      lines.push('next: call render with this planId.');
      return textResult(lines.join('\n'), { planId: outcome.planId, warnings: outcome.warnings });
    },
  );
}
