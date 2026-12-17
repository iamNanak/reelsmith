import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

const MEDIA_FILE = /\.(?:jpe?g|png|webp|mp4|mov|m4v)$/iu;
const VIDEO_FILE = /\.(?:mp4|mov|m4v)$/iu;

/** True when `media` is a video clip path; anything else the slot accepts is a picture. */
export function isVideoMedia(media: string): boolean {
  return VIDEO_FILE.test(media);
}

const fraction = z.number().min(0).max(1);

export const DeviceFrameSlots = z
  .strictObject({
    device: z.enum(['browser', 'phone'], { error: 'device must be "browser" or "phone"' }),
    /** Absolute path of a screenshot (.jpg, .jpeg, .png, .webp) or screen recording (.mp4, .mov, .m4v). */
    media: z
      .string()
      .trim()
      .min(1)
      .max(1024)
      .refine((path) => MEDIA_FILE.test(path), {
        error:
          'media must be a screenshot (.jpg, .jpeg, .png, .webp) or a screen recording (.mp4, .mov, .m4v) file path',
      }),
    /** Where in a recording to start, in ms. Video only. */
    startMs: z.int().min(0).max(3_600_000).optional(),
    /** The address shown in a browser frame, e.g. "example.com/plans". Browser only. */
    url: slotText(40).optional(),
    /** How far a screenshot scrolls by the stressed word, 0 (top) to 1 (bottom). Image only. */
    scroll: fraction.optional(),
    /** Where a click lands, as fractions of the screen. */
    click: z.strictObject({ x: fraction, y: fraction }).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.url !== undefined && data.device === 'phone') {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'a phone frame has no address bar; drop url',
      });
    }
    if (data.startMs !== undefined && !isVideoMedia(data.media)) {
      ctx.addIssue({
        code: 'custom',
        path: ['startMs'],
        message: 'startMs only applies to a recording; drop startMs for a screenshot',
      });
    }
    if (data.scroll !== undefined && isVideoMedia(data.media)) {
      ctx.addIssue({
        code: 'custom',
        path: ['scroll'],
        message: 'a recording scrolls by itself; drop scroll',
      });
    }
  });

export type DeviceFrameData = z.output<typeof DeviceFrameSlots>;
