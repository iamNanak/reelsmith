import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { mergeBrandTerms, type BrandTerm } from '../../domain/brand-terms.js';
import { errorResult, textResult } from './tool-kit.js';

const MAX_TERMS = 200;

const DESCRIPTION = `Read or change the user's brand vocabulary: names they want spelled one way in every reel (products, brands, people, places), saved in the Reelsmith folder and used for every clip. With no arguments it lists the terms.
plan_edit adds a captions.replace rule for each term it hears in the kept words: always for case and spacing ("reel smith" → "Reelsmith"), for each soundsLike (what the transcript writes instead), and for a near miss of a long name (8+ letters) only where whisper was unsure. The plan's own captions.replace and overrides win.
Call it when the user names their product or brand, or when you fix the same misheard name a second time; then call plan_edit again so the new plan picks it up.`;

const TermInput = z.object({
  term: z.string().trim().min(1).max(40).describe('The name as it must appear, e.g. "Reelsmith"'),
  soundsLike: z
    .array(z.string().trim().min(1).max(60))
    .max(5)
    .optional()
    .describe('How the transcript writes it instead (1–6 words each), e.g. ["real smith"]'),
});

const FULL = engineError(
  'BRAND_VOCABULARY_FULL',
  `The brand vocabulary holds at most ${String(MAX_TERMS)} terms.`,
  'Remove terms the user no longer uses, then add the new ones.',
);

function termLine(term: BrandTerm): string {
  const alike =
    term.soundsLike === undefined ? '' : ` (sounds like: ${term.soundsLike.join(', ')})`;
  return `  ${term.term}${alike}`;
}

export function registerBrandVocabularyTool(server: McpServer, services: Services): void {
  server.registerTool(
    'brand_vocabulary',
    {
      title: 'Brand vocabulary',
      description: DESCRIPTION,
      inputSchema: {
        add: z
          .array(TermInput)
          .max(50)
          .optional()
          .describe('Terms to add (a term again replaces it)'),
        remove: z.array(z.string().min(1)).max(50).optional().describe('Terms to remove, any case'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ add, remove }) => {
      const saved = await services.work.loadBrandTerms();
      const terms = mergeBrandTerms(saved, {
        ...(add === undefined ? {} : { add: add.map(toTerm) }),
        ...(remove === undefined ? {} : { remove }),
      });
      if (terms.length > MAX_TERMS) return errorResult(FULL);
      if (add !== undefined || remove !== undefined) await services.work.saveBrandTerms(terms);
      const lines = [
        `brand vocabulary: ${String(terms.length)} term${terms.length === 1 ? '' : 's'}`,
        ...terms.map(termLine),
        'next: plan_edit applies these to every new plan (call it again for a plan saved before).',
      ];
      return textResult(lines.join('\n'), { terms });
    },
  );
}

function toTerm(input: z.infer<typeof TermInput>): BrandTerm {
  return input.soundsLike === undefined || input.soundsLike.length === 0
    ? { term: input.term }
    : { term: input.term, soundsLike: input.soundsLike };
}
