// The ModelSender on the official Anthropic SDK, loaded only when a key is configured.
import type { ModelRequest, ModelSender } from './claude-agent.js';

export function createAnthropicSender(apiKey: string): ModelSender {
  return async (req: ModelRequest) => {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey });
    const message = await client.beta.messages.create({
      model: req.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: req.schema } },
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
    });
    const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
    return { text: text.join(''), refused: message.stop_reason === 'refusal' };
  };
}
