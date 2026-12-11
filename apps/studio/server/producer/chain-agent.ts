// Asks each agent in turn: the rules first, then (if configured) a model. A later agent is asked
// only when no earlier one recognised the comment at all.
import type { AgentAnswer, EditAgent } from './edit-agent.port.js';
import { createRuleAgent } from './command-parser.js';
import { createAnthropicSender } from './anthropic-sender.js';
import { DEFAULT_MODEL, createClaudeAgent } from './claude-agent.js';

export function chainAgents(agents: readonly EditAgent[]): EditAgent {
  return {
    name: agents.map((a) => a.name).join('+'),
    propose: async (ctx) => {
      let last: AgentAnswer = { kind: 'none', message: 'No edit agent is configured.' };
      for (const agent of agents) {
        last = await agent.propose(ctx);
        if (last.kind === 'edit' || last.unmatched !== true) return last;
      }
      return last;
    },
  };
}

/** Rules always; Claude too when ANTHROPIC_API_KEY is set (model: REELSMITH_STUDIO_MODEL). */
export function agentFromEnv(
  env: NodeJS.ProcessEnv,
  reviseGuide: () => Promise<string>,
): EditAgent {
  const key = env['ANTHROPIC_API_KEY'];
  if (key === undefined || key.trim() === '') return createRuleAgent();
  const model = env['REELSMITH_STUDIO_MODEL']?.trim() ?? '';
  const claude = createClaudeAgent({
    model: model === '' ? DEFAULT_MODEL : model,
    send: createAnthropicSender(key),
    reviseGuide,
  });
  return chainAgents([createRuleAgent(), claude]);
}
