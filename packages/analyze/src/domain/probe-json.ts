import { z } from 'zod';

/**
 * The subset of `ffprobe -print_format json -show_format -show_streams` that analyze reads.
 * Loose objects: ffprobe adds fields between versions and we must not reject them.
 */
const StreamSchema = z.looseObject({
  codec_type: z.string().optional(),
  codec_name: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  r_frame_rate: z.string().optional(),
  avg_frame_rate: z.string().optional(),
  nb_frames: z.string().optional(),
  duration: z.string().optional(),
  color_space: z.string().optional(),
  color_range: z.string().optional(),
  color_transfer: z.string().optional(),
  disposition: z.looseObject({ attached_pic: z.number().optional() }).optional(),
  tags: z.looseObject({ rotate: z.string().optional() }).optional(),
  side_data_list: z.array(z.looseObject({ rotation: z.number().optional() })).optional(),
});

export const ProbeJsonSchema = z.looseObject({
  streams: z.array(StreamSchema),
  format: z
    .looseObject({
      duration: z.string().optional(),
      format_name: z.string().optional(),
    })
    .optional(),
});

export type ProbeJson = z.infer<typeof ProbeJsonSchema>;
export type ProbeStream = z.infer<typeof StreamSchema>;

export interface Fraction {
  readonly num: number;
  readonly den: number;
}

/** "30000/1001" → {num, den}; "0/0" and junk → undefined. */
export function parseFraction(text: string | undefined): Fraction | undefined {
  const match = /^(\d+)\/(\d+)$/.exec(text ?? '');
  if (match === null) {
    return undefined;
  }
  const num = Number(match[1]);
  const den = Number(match[2]);
  return num > 0 && den > 0 ? { num, den } : undefined;
}

/** "83.041667" seconds → 83042 ms; missing or junk → undefined. */
export function secondsToMs(text: string | undefined): number | undefined {
  const seconds = Number(text);
  return text !== undefined && Number.isFinite(seconds) && seconds > 0
    ? Math.round(seconds * 1000)
    : undefined;
}

export function parseCount(text: string | undefined): number | undefined {
  const count = Number(text);
  return text !== undefined && Number.isInteger(count) && count > 0 ? count : undefined;
}
