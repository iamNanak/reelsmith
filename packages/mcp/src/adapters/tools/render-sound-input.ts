import { z } from 'zod';
import type { RenderOptions } from '../../domain/render-options.js';

const CensorInput = z
  .object({
    mode: z
      .enum(['bleep', 'mute'])
      .optional()
      .describe('bleep (a tone over the word, the default) or mute (silence)'),
    words: z
      .array(z.string().trim().min(1).max(40).regex(/^\S+$/u, 'one word, no spaces'))
      .max(100)
      .optional()
      .describe(
        'Extra words to hide, as spoken in the transcript; "act*" matches every word starting with "act"',
      ),
    defaultList: z
      .boolean()
      .optional()
      .describe('Also use the built-in curse-word list (English and Hinglish). Default true'),
  })
  .describe('Bleep or mute curse words and mask them in the captions');

export const SOUND_SHAPE = {
  enhanceAudio: z
    .enum(['off', 'light', 'standard', 'strong'])
    .optional()
    .describe('Voice clean-up strength; off (the default) keeps the voice as recorded'),
  censor: CensorInput.optional(),
};

/** The tool's sound fields as the render options the job keeps. */
export function soundOptions(input: {
  enhanceAudio?: RenderOptions['enhance'] | undefined;
  censor?: z.infer<typeof CensorInput> | undefined;
}): RenderOptions {
  const { enhanceAudio, censor } = input;
  return {
    ...(enhanceAudio === undefined ? {} : { enhance: enhanceAudio }),
    ...(censor === undefined
      ? {}
      : {
          censor: {
            mode: censor.mode ?? 'bleep',
            words: censor.words ?? [],
            defaults: censor.defaultList ?? true,
          },
        }),
  };
}
