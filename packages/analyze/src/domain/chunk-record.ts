import { z } from 'zod';
import type { ChunkWindow } from './chunks.js';

/** Bump when a chunk's saved words change for the same audio and model. */
const CHUNK_VERSION = 1;

const RangeSchema = z.object({ startMs: z.number(), endMs: z.number() });

const ChunkRecordSchema = z.object({
  version: z.literal(CHUNK_VERSION),
  window: z.object({ index: z.number().int(), startMs: z.number(), endMs: z.number() }),
  model: z.string(),
  language: z.string(),
  words: z.array(
    z.object({ text: z.string(), startMs: z.number(), endMs: z.number(), confidence: z.number() }),
  ),
  speech: z.array(RangeSchema),
});

/** One transcribed chunk in source time: whisper's words (sound tags dropped) and VAD speech. */
export type ChunkRecord = z.infer<typeof ChunkRecordSchema>;

export function chunkRecord(fields: Omit<ChunkRecord, 'version'>): ChunkRecord {
  return { version: CHUNK_VERSION, ...fields };
}

/** A saved chunk, only when it is for exactly this window and model. */
export function readChunkRecord(
  raw: unknown,
  want: { window: ChunkWindow; model: string },
): ChunkRecord | undefined {
  const parsed = ChunkRecordSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { window, model } = parsed.data;
  const same =
    model === want.model &&
    window.index === want.window.index &&
    window.startMs === want.window.startMs &&
    window.endMs === want.window.endMs;
  return same ? parsed.data : undefined;
}

/** `<dir>/chunks/chunk-03.json` (and `.wav` while it is being transcribed). */
export function chunkPath(dir: string, index: number, ext: 'json' | 'wav'): string {
  return `${dir}/chunks/chunk-${String(index).padStart(2, '0')}.${ext}`;
}
