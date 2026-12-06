import { z } from 'zod';
import type { RawToken } from '../domain/tokens-to-words.js';
import type { RawTranscript } from '../ports/speech.port.js';

/** The parts of `whisper-cli -ojf` output analyze reads. */
const WhisperJsonSchema = z.looseObject({
  result: z.looseObject({ language: z.string() }).optional(),
  transcription: z.array(
    z.looseObject({
      tokens: z.array(
        z.looseObject({
          text: z.string(),
          offsets: z.looseObject({ from: z.number(), to: z.number() }),
          p: z.number(),
          /** Centiseconds; -1 when DTW did not run. */
          t_dtw: z.number().optional(),
        }),
      ),
    }),
  ),
});

/**
 * The file must have been decoded as latin1, so each char is one byte of whisper's output.
 * Chars above 0xFF can only come from \u escapes and are re-encoded as UTF-8.
 */
export function byteStringToBytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0xff) {
      bytes.push(code);
    } else {
      bytes.push(...new TextEncoder().encode(char));
    }
  }
  return Uint8Array.from(bytes);
}

/** Parses whisper JSON text (decoded as latin1) into raw tokens; undefined when malformed. */
export function parseWhisperJson(
  latin1Text: string,
  fallbackLanguage: string,
): RawTranscript | undefined {
  let json: unknown;
  try {
    json = JSON.parse(latin1Text);
  } catch {
    return undefined;
  }
  const parsed = WhisperJsonSchema.safeParse(json);
  if (!parsed.success) {
    return undefined;
  }
  const tokens: RawToken[] = parsed.data.transcription.flatMap((segment) =>
    segment.tokens.map((token) => ({
      bytes: byteStringToBytes(token.text),
      startMs: token.offsets.from,
      endMs: token.offsets.to,
      p: token.p,
      ...(token.t_dtw !== undefined && token.t_dtw >= 0 ? { dtwMs: token.t_dtw * 10 } : {}),
    })),
  );
  return { language: parsed.data.result?.language ?? fallbackLanguage, tokens };
}
