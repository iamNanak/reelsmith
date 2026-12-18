import { z } from 'zod';
import { TRANSITION_MODES, type RenderLook } from '../../domain/render-look.js';

/** The render tool's social-look inputs (render-look.ts), every one optional and off by default. */
export const LOOK_SHAPE = {
  emojis: z
    .enum(['off', 'auto'])
    .optional()
    .describe('Emoji pops on key words: "auto" picks them, default "off"'),
  emojiOverrides: z
    .array(
      z.strictObject({
        word: z.number().int().min(0).describe('Word index from the analysis transcript'),
        emoji: z
          .string()
          .min(1)
          .max(16)
          .nullable()
          .describe('An emoji (🔥) or code point (1f525) for this word; null: none here'),
      }),
    )
    .max(40)
    .optional()
    .describe('Pin or remove single pops; turns emoji pops on'),
  emojiPlacement: z
    .enum(['auto', 'caption'])
    .optional()
    .describe(
      'Where emoji pops sit: "auto" above the captions (default), "caption" beside the caption line of the word',
    ),
  transitions: z
    .enum(TRANSITION_MODES)
    .optional()
    .describe('Cut transitions: "none" (default), "auto", or one kind for every chosen cut'),
  autoColour: z
    .enum(['off', 'on'])
    .optional()
    .describe('Automatic white balance, exposure and contrast from the clip, default "off"'),
  colourStrength: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('How much of the auto colour correction to use, 0–1, default 0.7'),
};

/** The tool's look fields without the absent ones (exactOptionalPropertyTypes). */
export function lookOf(input: Record<string, unknown>): RenderLook {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}
